import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import { fetchEngagement } from '../services/engagementStats';
import { env } from '../config/env';
import type { AuthContext, PostScope } from '../types/roles';
import { AppError } from '../utils/errors';
import { resolveAuth } from '../utils/resolveAuth';
import { room } from './rooms';

/**
 * PRINCIPE DE SÉCURITÉ : le temps réel n'envoie que des SIGNAUX (identifiants, compteurs agrégés).
 * Le contenu (texte, médias, commentaires) est toujours relu par l'API REST, qui applique les règles de
 * visibilité. Aucune règle d'autorisation n'est dupliquée dans la couche temps réel.
 */
let io: Server | null = null;
const NIL_USER = '00000000-0000-0000-0000-000000000000';
const MAX_WATCHED_POSTS = 3; // fenêtres de commentaires surveillées en même temps par un appareil

export interface PostRef {
  companyId: string; postId: string; scope: PostScope; storeId: string | null; departmentId: string | null;
}

/** Salles des personnes qui voient une publication (mêmes règles que le fil). */
function audienceRooms(p: PostRef): string[] {
  const c = p.companyId;
  switch (p.scope) {
    case 'company': return [room.company(c)];                                            // tout le monde, RH inclus
    case 'store': return [room.store(c, p.storeId!), room.hr(c)];                        // le magasin (manager compris) + RH
    case 'team': return [room.department(c, p.departmentId!), room.managers(c, p.storeId!), room.hr(c)];
  }
}

/** Salles auxquelles un employé appartient d'office, selon son profil EN BASE. */
function memberRooms(a: AuthContext): string[] {
  const c = a.companyId!;
  const rooms = [room.user(c, a.userId), room.company(c)];
  if (a.role === 'hr_admin') rooms.push(room.hr(c));
  if (a.storeId) {
    rooms.push(room.store(c, a.storeId));
    if (a.role === 'store_manager') {
      if (a.departmentId) rooms.push(room.departmentManagers(c, a.departmentId));
      else rooms.push(room.managers(c, a.storeId));
    }
  }
  if (a.departmentId) rooms.push(room.department(c, a.departmentId));
  return rooms;
}

const watchSchema = z.object({ postId: z.string().uuid() });

export function initRealtime(httpServer: HttpServer, deps: { canViewPost: (auth: AuthContext, postId: string) => Promise<unknown> }) {
  const configuredOrigins = env.CORS_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean);
  io = new Server(httpServer, {
    cors: { origin: configuredOrigins?.length ? configuredOrigins : env.NODE_ENV === 'production' ? false : '*' },
    transports: ['websocket'],    // pas de long-polling : évite d'imposer des sessions "collantes" derrière un load balancer
    maxHttpBufferSize: 10_000,    // les clients n'envoient que de minuscules messages
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  // Authentification à la connexion : mêmes règles que l'API REST (resolveAuth)
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token) return next(new Error('AUTH_MISSING_TOKEN'));
      const auth = await resolveAuth(token);
      if (!auth.companyId) return next(new Error('TENANT_REQUIRED'));
      if (auth.mustChangePassword) return next(new Error('PASSWORD_CHANGE_REQUIRED'));
      socket.data.auth = auth;
      next();
    } catch (e) {
      next(new Error(e instanceof AppError ? e.code : 'INTERNAL'));
    }
  });

  io.on('connection', (socket) => {
    const auth = socket.data.auth as AuthContext;
    socket.join(memberRooms(auth));
    const watched: string[] = [];

    // Seule salle choisie par le client : les commentaires d'un post, après vérification de visibilité
    socket.on('comments:watch', async (payload: unknown, ack?: (r: { ok: boolean; code?: string }) => void) => {
      try {
        const { postId } = watchSchema.parse(payload);
        await deps.canViewPost(auth, postId); // 404 si le post n'est pas visible par cet utilisateur
        if (!watched.includes(postId)) watched.push(postId);
        while (watched.length > MAX_WATCHED_POSTS) socket.leave(room.post(auth.companyId!, watched.shift()!));
        socket.join(room.post(auth.companyId!, postId));
        ack?.({ ok: true });
      } catch (e) {
        ack?.({ ok: false, code: e instanceof AppError ? e.code : 'INVALID_REQUEST' });
      }
    });

    socket.on('comments:unwatch', (payload: unknown) => {
      const parsed = watchSchema.safeParse(payload);
      if (!parsed.success) return;
      const i = watched.indexOf(parsed.data.postId);
      if (i !== -1) watched.splice(i, 1);
      socket.leave(room.post(auth.companyId!, parsed.data.postId));
    });
  });

  return io;
}

export function closeRealtime(): Promise<void> {
  return new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));
}

// ---------------------------------------------------------------------------
// Émetteurs (sans effet si le temps réel n'est pas initialisé : scripts, tests)
// ---------------------------------------------------------------------------

/** Nouvelle publication : signal à l'audience, sauf à l'auteur (son app se rafraîchit déjà). */
export function emitNewPost(p: PostRef & { authorId: string }) {
  io?.to(audienceRooms(p)).except(room.user(p.companyId, p.authorId)).emit('post:new', { postId: p.postId, scope: p.scope });
}

/**
 * Compteurs de réactions / commentaires. Regroupés : 1 envoi par seconde et par post au maximum,
 * calculé au dernier moment. Sans cela, 500 réactions sur une annonce nationale = 500 diffusions à 5 000 appareils.
 */
const pendingEngagement = new Set<string>();
export function scheduleEngagement(ref: PostRef) {
  if (!io || pendingEngagement.has(ref.postId)) return; // un envoi est déjà planifié : il portera les derniers chiffres
  pendingEngagement.add(ref.postId);
  setTimeout(async () => {
    pendingEngagement.delete(ref.postId);
    try {
      const s = (await fetchEngagement(ref.companyId, NIL_USER, [ref.postId])).get(ref.postId);
      io?.to(audienceRooms(ref)).emit('post:engagement', {
        postId: ref.postId, reactionCounts: s?.reactionCounts ?? {}, commentCount: s?.commentCount ?? 0, // agrégats : pas de "ma réaction"
      });
    } catch (e) {
      console.error('Diffusion des compteurs impossible', e);
    }
  }, 1000);
}

/** Commentaires : uniquement aux appareils qui ont la fenêtre de commentaires de CE post ouverte. */
export const emitCommentNew = (p: { companyId: string; postId: string; commentId: string }) =>
  io?.to(room.post(p.companyId, p.postId)).emit('comment:new', { postId: p.postId, commentId: p.commentId });
export const emitCommentDeleted = (p: { companyId: string; postId: string; commentId: string }) =>
  io?.to(room.post(p.companyId, p.postId)).emit('comment:deleted', { postId: p.postId, commentId: p.commentId });

/**
 * Signalement d'absence ou retard en direct aux managers du magasin et aux RH
 */
export function emitAbsenceCreated(p: { companyId: string; storeId: string | null; departmentId: string | null; absenceId: string }) {
  if (!io) return;
  const targets = [room.hr(p.companyId)];
  if (p.storeId) {
    if (p.departmentId) targets.push(room.departmentManagers(p.companyId, p.departmentId));
    targets.push(room.managers(p.companyId, p.storeId));
  }
  io.to(targets).emit('absence:new', { absenceId: p.absenceId });
}

export function emitAbsenceUpdated(p: { companyId: string; userId: string; absenceId: string; status: string }) {
  if (!io) return;
  io.to(room.user(p.companyId, p.userId)).emit('absence:updated', { absenceId: p.absenceId, status: p.status });
}

/** Offre d'échange : seulement le collègue ciblé ou les collègues du magasin, jamais l'entreprise entière. */
export function emitShiftSwapCreated(p: {
  companyId: string; storeId: string; departmentId: string | null; requesterId: string; targetUserId: string | null; swapId: string;
}) {
  if (!io) return;
  const recipients = p.targetUserId ? room.user(p.companyId, p.targetUserId) : p.departmentId
    ? room.department(p.companyId, p.departmentId) : room.store(p.companyId, p.storeId);
  io.to(recipients).except(room.user(p.companyId, p.requesterId)).emit('shift-swap:new', { swapId: p.swapId, status: 'pending_peer' });
}

/** Réponse du collègue ou décision manager : notifie les intéressés et, à valider, les responsables du magasin. */
export function emitShiftSwapUpdated(p: {
  companyId: string; storeId: string; departmentId: string | null; requesterId: string; targetUserId: string | null;
  swapId: string; status: string;
}) {
  if (!io) return;
  const people = [room.user(p.companyId, p.requesterId)];
  if (p.targetUserId) people.push(room.user(p.companyId, p.targetUserId));
  io.to(people).emit('shift-swap:updated', { swapId: p.swapId, status: p.status });
  if (p.status === 'pending_manager') {
    const managerRooms = [room.hr(p.companyId), room.managers(p.companyId, p.storeId)];
    if (p.departmentId) managerRooms.push(room.departmentManagers(p.companyId, p.departmentId));
    io.to(managerRooms)
      .emit('shift-swap:new', { swapId: p.swapId, status: p.status });
  }
}

/**
 * Coupe tous les appareils connectés d'un employé.
 *  - 'disabled' / 'password_reset' : l'app se déconnecte (offboarding instantané, y compris du canal temps réel)
 *  - 'refresh' : rôle ou rattachement modifié => l'app se reconnecte et récupère ses nouvelles salles
 */
export function kickUser(companyId: string, userId: string, reason: 'disabled' | 'password_reset' | 'refresh') {
  if (!io) return;
  const target = room.user(companyId, userId);
  if (reason !== 'refresh') io.to(target).emit('session:revoked', { reason });
  setTimeout(() => io?.in(target).disconnectSockets(true), 250); // laisse partir le message avant de couper
}

