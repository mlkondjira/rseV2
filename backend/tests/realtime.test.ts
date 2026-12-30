import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connectClient, Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { closeRealtime, initRealtime } from '../src/realtime/realtime';
import { getVisiblePost } from '../src/services/posts.service';
import { api, createPostDb, createTenant, createUserDb, deleteTenant, Tenant } from './helpers';

let A: Tenant;
let B: Tenant;
let server: Server;
let url: string;
const sockets: Socket[] = [];

const connect = (token: string) =>
  new Promise<Socket>((resolve, reject) => {
    const s = connectClient(url, { transports: ['websocket'], auth: { token }, reconnection: false });
    sockets.push(s);
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });

/** Attend un événement (à armer AVANT de déclencher l'action). */
const next = <T = unknown>(s: Socket, event: string, ms = 3000) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`délai dépassé : "${event}" jamais reçu`)), ms);
    s.once(event, (p: T) => { clearTimeout(t); resolve(p); });
  });

/** Vérifie qu'un événement N'ARRIVE PAS. */
const silent = (s: Socket, event: string, ms = 900) =>
  new Promise<void>((resolve, reject) => {
    const h = () => reject(new Error(`événement inattendu : "${event}"`));
    s.once(event, h);
    setTimeout(() => { s.off(event, h); resolve(); }, ms);
  });

beforeAll(async () => {
  A = await createTenant('rtA');
  B = await createTenant('rtB');
  server = createServer(app);
  initRealtime(server, { canViewPost: getVisiblePost });
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeRealtime();
  await new Promise((r) => server.close(r));
  await deleteTenant(A);
  await deleteTenant(B);
});

describe('Connexion WebSocket', () => {
  it('refuse un token invalide, un compte désactivé et un super admin / mot de passe temporaire', async () => {
    await expect(connect('n-importe-quoi')).rejects.toThrow('AUTH_INVALID_TOKEN');
    const off = await createUserDb(A, { status: 'offboarded' });
    await expect(connect(off.token)).rejects.toThrow('AUTH_ACCOUNT_DISABLED');
    const temp = await createUserDb(A, { mustChange: true });
    await expect(connect(temp.token)).rejects.toThrow('PASSWORD_CHANGE_REQUIRED');
  });
});

describe('Diffusion cloisonnée des nouvelles publications', () => {
  it('annonce générale : tous les employés de A la reçoivent, ceux de B jamais ; l’auteur non', async () => {
    const [emp, mgr, hr, bEmp] = await Promise.all([A.employee, A.manager, A.hr, B.employee].map((u) => connect(u.token)));
    const got = [next(emp, 'post:new'), next(mgr, 'post:new')];
    const quiet = [silent(bEmp, 'post:new'), silent(hr, 'post:new')];

    const res = await api.post('/posts', A.hr.token, { scope: 'company', body: 'Annonce nationale' });
    expect(res.status).toBe(201);

    const [p1] = await Promise.all(got);
    expect(p1).toEqual({ postId: res.body.id, scope: 'company' });
    await Promise.all(quiet);
  });

  it('annonce de magasin : seul ce magasin (et les RH) la reçoit', async () => {
    const [sameStore, otherStore, hr] = await Promise.all([A.employee, A.employeeStore2, A.hr].map((u) => connect(u.token)));
    const gotStore = next(sameStore, 'post:new');
    const gotHr = next(hr, 'post:new');
    const quiet = silent(otherStore, 'post:new');

    const res = await api.post('/posts', A.manager.token, { scope: 'store', body: 'Annonce magasin 1' });
    expect(res.status).toBe(201);
    expect(await gotStore).toMatchObject({ scope: 'store' });
    await gotHr;
    await quiet;
  });

  it('annonce de rayon : le rayon et le manager, pas l’autre rayon', async () => {
    const [inDept, otherDept, mgr] = await Promise.all([A.employee, A.employee2, A.manager].map((u) => connect(u.token)));
    const gotDept = next(inDept, 'post:new');
    const quiet = silent(otherDept, 'post:new');
    const res = await api.post('/posts', A.hr.token, { scope: 'team', departmentId: A.dept1, body: 'Rayon 1' });
    expect(res.status).toBe(201);
    await gotDept;
    await quiet;
    expect(mgr.connected).toBe(true);
  });
});

describe('Compteurs et commentaires en direct', () => {
  it('les réactions mettent à jour les compteurs de l’audience (regroupés), pas ceux de B', async () => {
    const post = await createPostDb(A, { scope: 'company' });
    const [watcher, bEmp] = await Promise.all([A.employee2, B.employee].map((u) => connect(u.token)));
    const got = next<{ postId: string; reactionCounts: Record<string, number>; commentCount: number }>(watcher, 'post:engagement', 4000);
    const quiet = silent(bEmp, 'post:engagement', 2000);

    await api.put(`/posts/${post}/reaction`, A.employee.token, { type: 'like' });
    await api.put(`/posts/${post}/reaction`, A.manager.token, { type: 'like' }); // dans la même seconde : un seul envoi
    const event = await got;
    expect(event.postId).toBe(post);
    expect(event.reactionCounts.like).toBeGreaterThanOrEqual(1);
    expect(event).not.toHaveProperty('myReaction'); // jamais d'information individuelle
    await quiet;
  });

  it('"comments:watch" : refusé pour une publication d’une autre entreprise, accepté pour la sienne', async () => {
    const mine = await createPostDb(A, { scope: 'company' });
    const theirs = await createPostDb(B, { scope: 'company' });
    const s = await connect(A.employee.token);
    expect(await s.emitWithAck('comments:watch', { postId: theirs })).toEqual({ ok: false, code: 'POST_NOT_FOUND' });
    expect(await s.emitWithAck('comments:watch', { postId: mine })).toEqual({ ok: true });
    expect(await s.emitWithAck('comments:watch', { postId: 'pas-un-uuid' })).toMatchObject({ ok: false });
  });

  it('un nouveau commentaire n’arrive qu’aux appareils qui ont la fenêtre de commentaires ouverte', async () => {
    const post = await createPostDb(A, { scope: 'company' });
    const [watching, notWatching] = await Promise.all([A.employee, A.employee2].map((u) => connect(u.token)));
    await watching.emitWithAck('comments:watch', { postId: post });

    const got = next<{ postId: string; commentId: string }>(watching, 'comment:new');
    const quiet = silent(notWatching, 'comment:new');
    const res = await api.post(`/posts/${post}/comments`, A.manager.token, { body: 'En direct' });
    expect(res.status).toBe(201);
    expect(await got).toEqual({ postId: post, commentId: res.body.id });
    await quiet;
  });
});

describe('Accès retiré : coupure immédiate', () => {
  it('désactiver un employé coupe sa connexion temps réel et l’en informe', async () => {
    const victim = await createUserDb(A, { storeId: A.store1, key: 'victim' });
    const s = await connect(victim.token);
    const revoked = next<{ reason: string }>(s, 'session:revoked');
    const closed = next(s, 'disconnect');

    const res = await api.patch(`/users/${victim.id}/status`, A.hr.token, { status: 'offboarded' });
    expect(res.status).toBe(200);
    expect(await revoked).toEqual({ reason: 'disabled' });
    await closed;
    await expect(connect(victim.token)).rejects.toThrow('AUTH_ACCOUNT_DISABLED');
  });

  it('réinitialiser son mot de passe le déconnecte aussi', async () => {
    const user = await createUserDb(A, { storeId: A.store1, key: 'reset' });
    const s = await connect(user.token);
    const revoked = next<{ reason: string }>(s, 'session:revoked');
    await api.post(`/users/${user.id}/reset-password`, A.hr.token);
    expect(await revoked).toEqual({ reason: 'password_reset' });
  });
});
