import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import {
  api, createCommentDb, createPostDb, createTenant, createUserDb, deleteTenant, feedIds, forgeToken, PASSWORD, Tenant,
} from './helpers';

/**
 * EXIGENCE CRITIQUE : aucune donnée de l'entreprise B ne doit être lisible ou modifiable par l'entreprise A.
 * On attaque avec le compte le PLUS privilégié (Admin RH de A) : si lui ne passe pas, personne d'autre ne passe.
 * Trois couches testées : API, contraintes de la base (clés composites), fonctions SQL.
 */
let A: Tenant;
let B: Tenant;
let postB: string;      // publication générale de B
let storePostB: string; // publication de magasin de B
let commentB: string;

beforeAll(async () => {
  A = await createTenant('A');
  B = await createTenant('B');
  postB = await createPostDb(B, { scope: 'company' });
  storePostB = await createPostDb(B, { scope: 'store', storeId: B.store1 });
  commentB = await createCommentDb(B, postB, B.employee.id, 'secret de B');
});
afterAll(async () => { await deleteTenant(A); await deleteTenant(B); });

describe('API : une ressource de B est introuvable (404) pour A, comme si elle n’existait pas', () => {
  const cases: Array<[string, () => PromiseLike<{ status: number }>]> = [
    ['GET    /posts/:id', () => api.get(`/posts/${postB}`, A.hr.token)],
    ['POST   /posts/:id/view', () => api.post(`/posts/${postB}/view`, A.hr.token)],
    ['GET    /posts/:id/stats', () => api.get(`/posts/${postB}/stats`, A.hr.token)],
    ['PUT    /posts/:id/reaction', () => api.put(`/posts/${postB}/reaction`, A.hr.token, { type: 'like' })],
    ['DELETE /posts/:id/reaction', () => api.del(`/posts/${postB}/reaction`, A.hr.token)],
    ['GET    /posts/:id/comments', () => api.get(`/posts/${postB}/comments`, A.hr.token)],
    ['POST   /posts/:id/comments', () => api.post(`/posts/${postB}/comments`, A.hr.token, { body: 'intrus' })],
    ['DELETE /comments/:id', () => api.del(`/comments/${commentB}`, A.hr.token)],
    ['GET    /users/:id', () => api.get(`/users/${B.employee.id}`, A.hr.token)],
    ['PATCH  /users/:id', () => api.patch(`/users/${B.employee.id}`, A.hr.token, { jobTitle: 'piraté' })],
    ['PATCH  /users/:id/status', () => api.patch(`/users/${B.employee.id}/status`, A.hr.token, { status: 'offboarded' })],
    ['POST   /users/:id/reset-password', () => api.post(`/users/${B.employee.id}/reset-password`, A.hr.token)],
    ['POST   /users/:id/unlock', () => api.post(`/users/${B.employee.id}/unlock`, A.hr.token)],
  ];
  it.each(cases)('%s', async (_name, call) => {
    expect((await call()).status).toBe(404);
  });

  it('aucune de ces attaques n’a modifié les données de B', async () => {
    const { data } = await supabaseAdmin.from('users').select('status, job_title').eq('id', B.employee.id).single();
    expect(data).toEqual({ status: 'active', job_title: null });
    const { data: c } = await supabaseAdmin.from('comments').select('deleted_at').eq('id', commentB).single();
    expect(c?.deleted_at).toBeNull();
  });
});

describe('API : les listes ne contiennent jamais de données de B', () => {
  it('fil d’actualités (tous les onglets, RH compris)', async () => {
    for (const scope of ['company', 'store', 'team']) {
      const ids = feedIds(await api.get(`/posts?scope=${scope}&limit=50`, A.hr.token));
      expect(ids).not.toContain(postB);
      expect(ids).not.toContain(storePostB);
    }
  });

  it('liste des employés et annuaire', async () => {
    const bIds = [B.hr, B.manager, B.employee, B.employee2, B.employeeStore2].map((u) => u.id);
    const list = await api.get('/users?limit=100', A.hr.token);
    const dir = await api.get('/users/directory?limit=100', A.employee.token);
    const dirHr = await api.get('/users/directory?limit=100', A.hr.token);
    for (const res of [list, dir, dirHr]) {
      expect(res.status).toBe(200);
      for (const u of res.body.items) expect(bIds).not.toContain(u.id);
    }
  });

  it('magasins et rayons proposés à la publication', async () => {
    const res = await api.get('/org', A.hr.token);
    expect(res.status).toBe(200);
    expect(res.body.stores.map((s: { id: string }) => s.id).sort()).toEqual([A.store1, A.store2].sort());
    expect(res.body.departments.map((d: { id: string }) => d.id).sort()).toEqual([A.dept1, A.dept2].sort());
  });

  it('journal d’audit : A ne voit pas les événements de B (et B voit les siens)', async () => {
    const created = await api.post('/posts', B.hr.token, { scope: 'company', body: 'Annonce de B' });
    expect(created.status).toBe(201);
    const bPostId = created.body.id as string;

    const aLogs = await api.get('/audit-logs?limit=100', A.hr.token);
    expect(aLogs.status).toBe(200);
    expect(aLogs.body.items.some((l: { targetId: string | null }) => l.targetId === bPostId)).toBe(false);

    const bLogs = await api.get('/audit-logs?action=post.created&limit=100', B.hr.token); // contrôle positif
    expect(bLogs.body.items.some((l: { targetId: string | null }) => l.targetId === bPostId)).toBe(true);
  });
});

describe('API : impossible de viser une ressource de B en écriture', () => {
  it('publier dans un magasin ou un rayon de B', async () => {
    const store = await api.post('/posts', A.hr.token, { scope: 'store', storeId: B.store1, body: 'x' });
    expect(store.status).toBe(400);
    expect(store.body.error.code).toBe('INVALID_TARGET');
    const team = await api.post('/posts', A.hr.token, { scope: 'team', departmentId: B.dept1, body: 'x' });
    expect(team.status).toBe(400);
    expect(team.body.error.code).toBe('INVALID_TARGET');
  });

  it('référencer un fichier du dossier de B', async () => {
    const res = await api.post('/posts', A.hr.token, {
      scope: 'company', body: 'x',
      media: [{ type: 'image', storagePath: `${B.company.id}/${randomUUID()}.jpg`, mimeType: 'image/jpeg', sizeBytes: 1000 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_MEDIA_PATH');
  });

  it('rattacher un nouvel employé à un magasin ou un rayon de B', async () => {
    const base = { employeeNumber: `X-${randomUUID().slice(0, 6)}`, firstName: 'A', lastName: 'B' };
    const s = await api.post('/users', A.hr.token, { ...base, storeId: B.store1 });
    const d = await api.post('/users', A.hr.token, { ...base, employeeNumber: `Y-${randomUUID().slice(0, 6)}`, departmentId: B.dept1 });
    expect(s.status).toBe(400);
    expect(d.status).toBe(400);
  });

  it('import CSV : un code magasin de B est inconnu pour A', async () => {
    const csv = `matricule;prenom;nom;code_magasin\nIMP-1;Awa;Ndiaye;${B.storeCode1}\n`;
    const res = await api.csv('/users/import', A.hr.token, csv);
    expect(res.status).toBe(422);
    expect(res.body.error.details.errors[0].field).toBe('code_magasin');
    const { count } = await supabaseAdmin.from('users').select('id', { count: 'exact', head: true })
      .eq('company_id', A.company.id).eq('employee_number', 'IMP-1');
    expect(count).toBe(0); // tout-ou-rien : rien n'a été créé
  });

  it('le client ne peut jamais imposer un company_id', async () => {
    const q = await api.get(`/posts?company_id=${B.company.id}`, A.hr.token);
    expect(q.status).toBe(400);
    expect(q.body.error.code).toBe('TENANT_ID_NOT_ALLOWED');
    const b = await api.post('/posts', A.hr.token, { companyId: B.company.id, scope: 'company', body: 'x' });
    expect(b.status).toBe(400);
    expect(b.body.error.code).toBe('TENANT_ID_NOT_ALLOWED');
  });

  it('les fichiers envoyés vont toujours dans le dossier de l’entreprise de l’auteur', async () => {
    const res = await api.post('/media/upload-url', A.hr.token, { mimeType: 'image/jpeg', sizeBytes: 1000 });
    expect(res.status).toBe(201);
    expect(res.body.storagePath.startsWith(`${A.company.id}/`)).toBe(true);
  });
});

describe('Authentification : le matricule n’existe qu’à l’intérieur d’une entreprise', () => {
  it('même matricule dans deux entreprises : chacun entre dans la sienne, avec son mot de passe', async () => {
    const shared = `SHARED-${randomUUID().slice(0, 6)}`;
    await createUserDb(A, { employeeNumber: shared, password: PASSWORD });
    const other = await createUserDb(B, { employeeNumber: shared, password: 'Autre-Pass-9' });

    const okA = await api.post('/auth/login', undefined, { companyCode: A.company.code, employeeNumber: shared, password: PASSWORD });
    expect(okA.status).toBe(200);
    expect(okA.body.user.companyId).toBe(A.company.id);

    const crossed = await api.post('/auth/login', undefined, { companyCode: A.company.code, employeeNumber: shared, password: 'Autre-Pass-9' });
    expect(crossed.status).toBe(401);

    const okB = await api.post('/auth/login', undefined, { companyCode: B.company.code, employeeNumber: shared, password: 'Autre-Pass-9' });
    expect(okB.status).toBe(200);
    expect(okB.body.user.id).toBe(other.id);
  });

  it('se connecter avec le code de A et le matricule d’un employé de B est refusé', async () => {
    const res = await api.post('/auth/login', undefined, {
      companyCode: A.company.code, employeeNumber: B.employee.employeeNumber, password: PASSWORD,
    });
    expect(res.status).toBe(401);
  });
});

describe('Jetons falsifiés', () => {
  it('un token dont le company_id ne correspond pas à la base est refusé', async () => {
    const forged = forgeToken({ sub: A.employee.id, cid: B.company.id, app_role: 'employee' });
    const res = await api.get('/posts', forged);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_INVALID_TOKEN');
  });

  it('algorithme "none" refusé', async () => {
    const none = jwt.sign({ sub: A.hr.id, cid: A.company.id, aud: 'authenticated' }, '', { algorithm: 'none' });
    expect((await api.get('/posts', none)).status).toBe(401);
  });

  it('un token falsifié ne devient pas valide en changeant le rôle (le rôle vient de la base)', async () => {
    const forged = forgeToken({ sub: A.employee.id, cid: A.company.id, app_role: 'hr_admin' });
    expect((await api.get('/users', forged)).status).toBe(403); // reste un employé
  });
});

describe('Base de données : les clés composites refusent toute référence entre entreprises, même avec la clé service', () => {
  const FK_VIOLATION = '23503';

  it('publication de A dans un magasin de B', async () => {
    const { error } = await supabaseAdmin.from('posts').insert({
      company_id: A.company.id, author_id: A.hr.id, scope: 'store', store_id: B.store1, body: 'x',
    });
    expect(error?.code).toBe(FK_VIOLATION);
  });

  it('commentaire, réaction et lecture de A sur une publication de B', async () => {
    const comment = await supabaseAdmin.from('comments')
      .insert({ company_id: A.company.id, post_id: postB, author_id: A.employee.id, body: 'x' });
    const reaction = await supabaseAdmin.from('reactions')
      .insert({ company_id: A.company.id, post_id: postB, user_id: A.employee.id, type: 'like' });
    const view = await supabaseAdmin.from('post_views')
      .insert({ company_id: A.company.id, post_id: postB, user_id: A.employee.id });
    expect(comment.error?.code).toBe(FK_VIOLATION);
    expect(reaction.error?.code).toBe(FK_VIOLATION);
    expect(view.error?.code).toBe(FK_VIOLATION);
  });

  it('employé de A rattaché à un magasin de B', async () => {
    const { error } = await supabaseAdmin.from('users').insert({
      company_id: A.company.id, store_id: B.store1, employee_number: `FK-${randomUUID().slice(0, 6)}`,
      first_name: 'x', last_name: 'y', password_hash: 'x', role: 'employee',
    });
    expect(error?.code).toBe(FK_VIOLATION);
  });
});

describe('Fonctions SQL : l’audience des notifications push ne sort jamais de l’entreprise', () => {
  it('audience_device_tokens', async () => {
    const tok = (label: string) => `${label}-${randomUUID()}-${randomUUID()}`;
    const tokens = { a1: tok('a1'), aStore2: tok('as2'), b: tok('b') };
    const dev = (u: { id: string; companyId: string }, t: string) =>
      ({ company_id: u.companyId, user_id: u.id, fcm_token: t, platform: 'android' });
    await supabaseAdmin.from('devices').insert([
      dev(A.employee, tokens.a1), dev(A.employeeStore2, tokens.aStore2), dev(B.employee, tokens.b),
    ]);

    const company = await supabaseAdmin.rpc('audience_device_tokens', {
      p_company: A.company.id, p_scope: 'company', p_store: null, p_department: null, p_exclude_user: A.hr.id,
    });
    const got = (company.data as Array<{ fcm_token: string }>).map((r) => r.fcm_token);
    expect(got).toContain(tokens.a1);
    expect(got).toContain(tokens.aStore2);
    expect(got).not.toContain(tokens.b);

    const store = await supabaseAdmin.rpc('audience_device_tokens', {
      p_company: A.company.id, p_scope: 'store', p_store: A.store1, p_department: null, p_exclude_user: A.hr.id,
    });
    const gotStore = (store.data as Array<{ fcm_token: string }>).map((r) => r.fcm_token);
    expect(gotStore).toContain(tokens.a1);
    expect(gotStore).not.toContain(tokens.aStore2); // autre magasin
    expect(gotStore).not.toContain(tokens.b);
  });
});
