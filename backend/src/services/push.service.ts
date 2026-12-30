import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, Messaging, MulticastMessage } from 'firebase-admin/messaging';
import { env } from '../config/env';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import type { AuthContext, PostScope } from '../types/roles';

const PAGE = 1000;  // lignes lues par appel SQL
const BATCH = 500;  // maximum de jetons par envoi FCM
const INVALID_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

let fcm: Messaging | null | undefined; // undefined = pas encore initialisé ; null = push désactivé

/** FCM est optionnel : sans clé de service, l'API fonctionne normalement mais n'envoie aucune notification. */
function getFcm(): Messaging | null {
  if (fcm !== undefined) return fcm;
  if (!env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    console.warn('FIREBASE_SERVICE_ACCOUNT_BASE64 absent : notifications push désactivées.');
    return (fcm = null);
  }
  const credentials = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
  const app = getApps()[0] ?? initializeApp({ credential: cert(credentials) });
  return (fcm = getMessaging(app));
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Message "urgent" : priorité haute, canal Android `urgent` (créé côté app), son par défaut sur iOS. */
function urgentMessage(title: string, body: string, data: Record<string, string>): Omit<MulticastMessage, 'tokens'> {
  return {
    notification: { title, body },
    data, // FCM n'accepte que des chaînes
    android: { priority: 'high', notification: { channelId: 'urgent' } },
    apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
  };
}

/** Envoie par lots de 500 et supprime les jetons morts (app désinstallée, jeton expiré). */
async function sendToTokens(messaging: Messaging, tokens: string[], message: Omit<MulticastMessage, 'tokens'>) {
  let sent = 0;
  const dead: string[] = [];
  for (let i = 0; i < tokens.length; i += BATCH) {
    const chunk = tokens.slice(i, i + BATCH);
    const res = await messaging.sendEachForMulticast({ ...message, tokens: chunk });
    sent += res.successCount;
    res.responses.forEach((r, idx) => {
      if (!r.success && r.error && INVALID_TOKEN.has(r.error.code)) dead.push(chunk[idx]);
    });
  }
  // Suppression par petits lots : les jetons (~160 caractères) allongent l'URL de la requête
  for (let i = 0; i < dead.length; i += 20) {
    await supabaseAdmin.from('devices').delete().in('fcm_token', dead.slice(i, i + 20));
  }
  return { sent, failed: tokens.length - sent };
}

/** Envoie un message à toute une audience (même cloisonnement que le fil), par pages de 1000 appareils. */
async function broadcast(
  messaging: Messaging,
  a: { companyId: string; scope: PostScope; storeId: string | null; departmentId: string | null; excludeUserId: string },
  message: Omit<MulticastMessage, 'tokens'>,
) {
  let total = 0;
  let sent = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .rpc('audience_device_tokens', {
        p_company: a.companyId, p_scope: a.scope, p_store: a.storeId, p_department: a.departmentId,
        p_exclude_user: a.excludeUserId,
      })
      .range(from, from + PAGE - 1);
    if (error) throw error;

    const tokens = ((data ?? []) as Array<{ fcm_token: string }>).map((r) => r.fcm_token);
    if (tokens.length > 0) {
      total += tokens.length;
      sent += (await sendToTokens(messaging, tokens, message)).sent;
    }
    if (tokens.length < PAGE) break;
  }
  return { sent, total };
}

interface UrgentPost {
  companyId: string; authorId: string; postId: string; scope: PostScope;
  storeId: string | null; departmentId: string | null; title?: string; body: string;
}

/**
 * Notification d'une publication urgente à son audience (même règles de cloisonnement que le fil).
 * Appelée en arrière-plan par createPost : une erreur ici ne fait JAMAIS échouer la publication.
 * Pour de très gros volumes, passer par une file de tâches (BullMQ) plutôt qu'en mémoire du process.
 */
export async function notifyUrgentPost(p: UrgentPost): Promise<void> {
  const messaging = getFcm();
  if (!messaging) return;

  const { data: author } = await supabaseAdmin
    .from('users').select('first_name, last_name').eq('id', p.authorId).eq('company_id', p.companyId).maybeSingle();
  const authorName = author ? `${author.first_name} ${author.last_name}` : 'Votre entreprise';

  const message = urgentMessage(
    `🚨 ${truncate(p.title?.trim() || 'Annonce urgente', 60)}`,
    truncate(p.body.trim(), 120) || `Publié par ${authorName}`,
    { type: 'post', postId: p.postId, scope: p.scope },
  );

  const { sent, total } = await broadcast(
    messaging,
    { companyId: p.companyId, scope: p.scope, storeId: p.storeId, departmentId: p.departmentId, excludeUserId: p.authorId },
    message,
  );
  console.info(`Push urgent ${p.postId} : ${sent}/${total} appareils`);
}

/** "Planning disponible" : notification ordinaire (pas le canal urgent) à l'équipe, ou à tout le magasin. */
export async function notifySchedulePublished(p: {
  companyId: string; authorId: string; weekStart: string; storeId: string; departmentId: string | null;
}): Promise<void> {
  const messaging = getFcm();
  if (!messaging) return;
  const [y, m, d] = p.weekStart.split('-');
  const { sent, total } = await broadcast(
    messaging,
    { companyId: p.companyId, scope: p.departmentId ? 'team' : 'store', storeId: p.storeId, departmentId: p.departmentId, excludeUserId: p.authorId },
    {
      notification: { title: '📅 Planning disponible', body: `Le planning de la semaine du ${d}/${m}/${y} est publié.` },
      data: { type: 'schedule', weekStart: p.weekStart },
      android: { priority: 'high' }, // sans canal "urgent" : notification ordinaire
      apns: { payload: { aps: { sound: 'default' } } },
    },
  );
  console.info(`Push planning ${p.weekStart} : ${sent}/${total} appareils`);
}

async function tokensForUsers(companyId: string, userIds: string[]) {
  if (userIds.length === 0) return [];
  const { data, error } = await supabaseAdmin
    .from('devices').select('fcm_token').eq('company_id', companyId).in('user_id', userIds);
  if (error) throw error;
  return (data ?? []).map((d) => d.fcm_token as string);
}

async function tokensForManagers(companyId: string, storeId: string | null, departmentId: string | null, excludeUserId?: string) {
  const base = () => {
    let query = supabaseAdmin.from('devices')
      .select('fcm_token, user:users!devices_user_id_company_id_fkey!inner(role, store_id, department_id, status)')
      .eq('company_id', companyId)
      .eq('user.status', 'active');
    if (excludeUserId) query = query.neq('user_id', excludeUserId);
    return query;
  };
  const hr = await base().eq('user.role', 'hr_admin');
  if (hr.error) throw hr.error;
  const managers = storeId ? await base().eq('user.role', 'store_manager').eq('user.store_id', storeId).is('user.department_id', null) : null;
  if (managers?.error) throw managers.error;
  const departmentManagers = storeId && departmentId
    ? await base().eq('user.role', 'store_manager').eq('user.store_id', storeId).eq('user.department_id', departmentId)
    : null;
  if (departmentManagers?.error) throw departmentManagers.error;
  return [...new Set([
    ...(hr.data ?? []).map((d) => d.fcm_token as string),
    ...(managers?.data ?? []).map((d) => d.fcm_token as string),
    ...(departmentManagers?.data ?? []).map((d) => d.fcm_token as string),
  ])];
}

/** Alerte générique, sans motif ni donnée de santé dans le push. */
export async function notifyAbsenceReported(p: { companyId: string; storeId: string | null; departmentId: string | null; reporterId: string }) {
  const messaging = getFcm();
  if (!messaging) return;
  const tokens = await tokensForManagers(p.companyId, p.storeId, p.departmentId, p.reporterId);
  if (tokens.length === 0) return;
  await sendToTokens(messaging, tokens, {
    notification: { title: 'Nouveau signalement', body: 'Un collaborateur de votre magasin a signalé un imprévu.' },
    data: { type: 'absence' },
    android: { priority: 'high' },
    apns: { payload: { aps: { sound: 'default' } } },
  });
}

/** Notifications ciblées pour chaque étape d'une demande d'échange. */
export async function notifyShiftSwap(p: {
  companyId: string; storeId: string; departmentId: string | null; requesterId: string; targetUserId: string | null;
  swapId: string; status: string;
}) {
  const messaging = getFcm();
  if (!messaging) return;

  if (p.status === 'pending_peer') {
    if (p.targetUserId) {
      const tokens = await tokensForUsers(p.companyId, [p.targetUserId]);
      if (tokens.length > 0) await sendToTokens(messaging, tokens, {
        notification: { title: 'Proposition d’échange', body: 'Un collègue vous propose un échange de créneau.' },
        data: { type: 'shift_swap', swapId: p.swapId, status: p.status },
        android: { priority: 'high' }, apns: { payload: { aps: { sound: 'default' } } },
      });
    } else {
      await broadcast(messaging, {
        companyId: p.companyId, scope: p.departmentId ? 'team' : 'store', storeId: p.storeId, departmentId: p.departmentId, excludeUserId: p.requesterId,
      }, {
        notification: { title: 'Créneau à échanger', body: 'Un collègue propose un échange dans votre magasin.' },
        data: { type: 'shift_swap', swapId: p.swapId, status: p.status },
        android: { priority: 'high' }, apns: { payload: { aps: { sound: 'default' } } },
      });
    }
    return;
  }

  if (p.status === 'pending_manager') {
    const tokens = await tokensForManagers(p.companyId, p.storeId, p.departmentId, p.requesterId);
    if (tokens.length > 0) await sendToTokens(messaging, tokens, {
      notification: { title: 'Échange à valider', body: 'Un collègue a accepté une proposition d’échange.' },
      data: { type: 'shift_swap', swapId: p.swapId },
      android: { priority: 'high' }, apns: { payload: { aps: { sound: 'default' } } },
    });
    return;
  }

  const tokens = await tokensForUsers(p.companyId, [p.requesterId, ...(p.targetUserId ? [p.targetUserId] : [])]);
  if (tokens.length === 0) return;
  const approved = p.status === 'approved';
  await sendToTokens(messaging, tokens, {
    notification: {
      title: approved ? 'Échange validé' : 'Échange refusé',
      body: approved ? 'Votre planning a été mis à jour.' : 'La proposition d’échange n’a pas été retenue.',
    },
      data: { type: 'shift_swap', swapId: p.swapId, status: p.status },
    android: { priority: 'high' }, apns: { payload: { aps: { sound: 'default' } } },
  });
}

/** Notification ciblée au salarié dont le shift a été modifié. */
export async function notifyShiftUpdated(p: {
  companyId: string; userId: string; date: string; startTime: string; endTime: string; weekStart: string;
}) {
  const messaging = getFcm();
  if (!messaging) return;
  const tokens = await tokensForUsers(p.companyId, [p.userId]);
  if (tokens.length === 0) return;

  const [y, m, d] = p.date.split('-');
  await sendToTokens(messaging, tokens, {
    notification: {
      title: '⏱️ Horaire modifié',
      body: `Votre shift du ${d}/${m}/${y} est désormais de ${p.startTime.slice(0, 5)} à ${p.endTime.slice(0, 5)}.`,
    },
    data: { type: 'schedule', weekStart: p.weekStart },
    android: { priority: 'high' },
    apns: { payload: { aps: { sound: 'default' } } },
  });
}

/** 1 seul push groupé par salarié après un import CSV de shifts (évite le spam par jour). */
export async function notifyShiftsImported(p: {
  companyId: string; userIds: string[]; weekStart: string;
}) {
  const messaging = getFcm();
  if (!messaging) return;
  const uniqueUsers = [...new Set(p.userIds)];
  if (uniqueUsers.length === 0) return;

  const tokens = await tokensForUsers(p.companyId, uniqueUsers);
  if (tokens.length === 0) return;

  await sendToTokens(messaging, tokens, {
    notification: {
      title: '📅 Planning mis à jour',
      body: 'Vos nouveaux horaires ont été ajoutés à votre planning.',
    },
    data: { type: 'schedule', weekStart: p.weekStart },
    android: { priority: 'high' },
    apns: { payload: { aps: { sound: 'default' } } },
  });
}

/** Notification de test vers ses propres appareils : permet de valider toute la chaîne FCM. */
export async function sendTestPush(auth: AuthContext) {
  const messaging = getFcm();
  if (!messaging) throw new AppError(503, 'PUSH_DISABLED', "Les notifications ne sont pas configurées sur le serveur.");

  const { data } = await supabaseAdmin
    .from('devices').select('fcm_token').eq('user_id', auth.userId).eq('company_id', auth.companyId!);
  const tokens = (data ?? []).map((d) => d.fcm_token as string);
  if (tokens.length === 0) throw new AppError(404, 'NO_DEVICE', "Aucun appareil enregistré pour votre compte.");

  return sendToTokens(messaging, tokens, urgentMessage('🔔 Test de notification', 'Tout fonctionne : vous recevrez les annonces urgentes.', { type: 'test' }));
}
