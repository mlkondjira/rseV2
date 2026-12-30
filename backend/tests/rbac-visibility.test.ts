import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { Actor, api, createCommentDb, createPostDb, createTenant, deleteTenant, feedIds, Tenant } from './helpers';

let T: Tenant;
beforeAll(async () => { T = await createTenant('rbac'); });
afterAll(async () => { await deleteTenant(T); });

describe('Droits par rôle', () => {
  it('un employé ne peut ni publier, ni gérer les comptes, ni lire le journal', async () => {
    const e = T.employee.token;
    expect((await api.post('/posts', e, { scope: 'company', body: 'x' })).status).toBe(403);
    expect((await api.get('/users', e)).status).toBe(403);
    expect((await api.get('/audit-logs', e)).status).toBe(403);
    expect((await api.get('/org', e)).status).toBe(403);
    expect((await api.post('/media/upload-url', e, { mimeType: 'image/jpeg', sizeBytes: 10 })).status).toBe(403);
    expect((await api.get(`/posts/${await createPostDb(T)}/stats`, e)).status).toBe(403);
  });

  it('un manager publie dans SON magasin et ses rayons, mais pas à toute l’entreprise ni dans un autre magasin', async () => {
    const m = T.manager.token;
    expect((await api.post('/posts', m, { scope: 'store', body: 'Magasin 1' })).status).toBe(201); // magasin déduit
    expect((await api.post('/posts', m, { scope: 'team', departmentId: T.dept1, body: 'Rayon 1' })).status).toBe(201);
    expect((await api.post('/posts', m, { scope: 'company', body: 'Tous' })).status).toBe(403);
    expect((await api.post('/posts', m, { scope: 'store', storeId: T.store2, body: 'Autre magasin' })).status).toBe(403);
  });

  it('un manager ne gère pas les comptes ; les RH oui', async () => {
    expect((await api.get('/users', T.manager.token)).status).toBe(403);
    expect((await api.get('/users', T.hr.token)).status).toBe(200);
  });

  it('un admin RH ne peut pas créer un super_admin, et un manager doit avoir un magasin', async () => {
    const base = { employeeNumber: `R-${Date.now()}`, firstName: 'a', lastName: 'b' };
    expect((await api.post('/users', T.hr.token, { ...base, role: 'super_admin' })).status).toBe(400);
    const noStore = await api.post('/users', T.hr.token, { ...base, employeeNumber: `R2-${Date.now()}`, role: 'store_manager' });
    expect(noStore.status).toBe(400);
    expect(noStore.body.error.code).toBe('STORE_REQUIRED');
  });

  it('upload : types et tailles contrôlés', async () => {
    expect((await api.post('/media/upload-url', T.hr.token, { mimeType: 'image/jpeg', sizeBytes: 500_000 })).status).toBe(201);
    const big = await api.post('/media/upload-url', T.hr.token, { mimeType: 'image/jpeg', sizeBytes: 11 * 1024 * 1024 });
    expect(big.status).toBe(400);
    expect(big.body.error.code).toBe('FILE_TOO_LARGE');
    expect((await api.post('/media/upload-url', T.hr.token, { mimeType: 'application/x-msdownload', sizeBytes: 100 })).status).toBe(400);
  });
});

describe('Annuaire cloisonné', () => {
  const ids = (res: { body: { items: Array<{ id: string }> } }) => res.body.items.map((u) => u.id).sort();

  it('employé : son rayon ; manager : son magasin ; RH : toute l’entreprise', async () => {
    expect(ids(await api.get('/users/directory', T.employee.token))).toEqual([T.employee.id]);
    expect(ids(await api.get('/users/directory', T.manager.token)))
      .toEqual([T.manager.id, T.employee.id, T.employee2.id].sort());
    expect(ids(await api.get('/users/directory?limit=100', T.hr.token)))
      .toEqual([T.hr, T.manager, T.employee, T.employee2, T.employeeStore2].map((u) => u.id).sort());
  });

  it('le téléphone n’est jamais exposé dans l’annuaire', async () => {
    const res = await api.get('/users/directory', T.manager.token);
    expect(JSON.stringify(res.body)).not.toContain(T.employee.phone);
  });
});

describe('Visibilité des publications (Général / Magasin / Rayon)', () => {
  let p: { company: string; store1: string; store2: string; team1: string; team2: string };

  beforeAll(async () => {
    p = {
      company: await createPostDb(T, { scope: 'company' }),
      store1: await createPostDb(T, { scope: 'store', storeId: T.store1 }),
      store2: await createPostDb(T, { scope: 'store', storeId: T.store2 }),
      team1: await createPostDb(T, { scope: 'team', storeId: T.store1, departmentId: T.dept1 }),
      team2: await createPostDb(T, { scope: 'team', storeId: T.store1, departmentId: T.dept2 }),
    };
  });

  // qui voit quoi : le détail (GET /posts/:id) applique les mêmes règles que le fil
  const expectations: Array<[string, () => Actor, Array<'company' | 'store1' | 'store2' | 'team1' | 'team2'>]> = [
    ['employé (magasin 1, rayon 1)', () => T.employee, ['company', 'store1', 'team1']],
    ['employé (magasin 1, rayon 2)', () => T.employee2, ['company', 'store1', 'team2']],
    ['employé (magasin 2)', () => T.employeeStore2, ['company', 'store2']],
    ['manager (magasin 1) : tout son magasin', () => T.manager, ['company', 'store1', 'team1', 'team2']],
    ['admin RH : tout', () => T.hr, ['company', 'store1', 'store2', 'team1', 'team2']],
  ];

  it.each(expectations)('%s', async (_label, actor, visible) => {
    for (const [key, id] of Object.entries(p)) {
      const res = await api.get(`/posts/${id}`, actor().token);
      expect(res.status, `${key} pour ${_label}`).toBe(visible.includes(key as keyof typeof p) ? 200 : 404);
    }
  });

  it('une publication expirée, programmée ou en brouillon est invisible pour les employés', async () => {
    const past = new Date(Date.now() - 3600_000).toISOString();
    const future = new Date(Date.now() + 3600_000).toISOString();
    const expired = await createPostDb(T, { expiresAt: past });
    const scheduled = await createPostDb(T, { publishedAt: future });
    const draft = await createPostDb(T, { status: 'draft' });
    for (const id of [expired, scheduled, draft]) {
      expect((await api.get(`/posts/${id}`, T.employee.token)).status).toBe(404);
    }
    const feed = feedIds(await api.get('/posts?scope=company&limit=50', T.employee.token));
    for (const id of [expired, scheduled, draft]) expect(feed).not.toContain(id);
  });

  it('un employé ne peut pas "voir" (accusé de lecture) une publication qui ne lui est pas destinée', async () => {
    expect((await api.post(`/posts/${p.team1}/view`, T.employee2.token)).status).toBe(404);
    expect((await api.post(`/posts/${p.team1}/view`, T.employee.token)).status).toBe(204);
  });

  it('accusé de lecture : "Vu par X %" calculé pour les RH et managers', async () => {
    const post = await createPostDb(T, { scope: 'store', storeId: T.store1 }); // audience : manager + 2 employés = 3
    await api.post(`/posts/${post}/view`, T.employee.token);
    await api.post(`/posts/${post}/view`, T.employee.token); // idempotent
    const stats = await api.get(`/posts/${post}/stats`, T.manager.token);
    expect(stats.status).toBe(200);
    expect(stats.body).toMatchObject({ viewedCount: 1, audienceCount: 3 });
    expect(stats.body.readPercent).toBeCloseTo(33.3, 1);
  });
});

describe('Réactions et commentaires', () => {
  let post: string;
  beforeAll(async () => { post = await createPostDb(T, { scope: 'company' }); });

  it('une seule réaction par employé, remplaçable et retirable ; les compteurs suivent', async () => {
    const like = await api.put(`/posts/${post}/reaction`, T.employee.token, { type: 'like' });
    expect(like.status).toBe(200);
    expect(like.body).toMatchObject({ myReaction: 'like', reactionCounts: { like: 1 } });

    const love = await api.put(`/posts/${post}/reaction`, T.employee.token, { type: 'love' });
    expect(love.body.reactionCounts).toEqual({ love: 1 }); // remplace, ne s'additionne pas
    await api.put(`/posts/${post}/reaction`, T.employee2.token, { type: 'love' });

    const feed = await api.get('/posts?scope=company&limit=50', T.employee.token);
    const card = [...feed.body.pinned, ...feed.body.items].find((x: { id: string }) => x.id === post);
    expect(card).toMatchObject({ myReaction: 'love', reactionCounts: { love: 2 } });

    const cleared = await api.del(`/posts/${post}/reaction`, T.employee.token);
    expect(cleared.body).toMatchObject({ myReaction: null, reactionCounts: { love: 1 } });
    expect((await api.put(`/posts/${post}/reaction`, T.employee.token, { type: 'nimporte' })).status).toBe(400);
  });

  it('commentaires : refusés si la publication ou l’entreprise les désactive', async () => {
    const closed = await createPostDb(T, { allowComments: false });
    const res = await api.post(`/posts/${closed}/comments`, T.employee.token, { body: 'salut' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('COMMENTS_DISABLED');

    await supabaseAdmin.from('companies').update({ allow_comments: false }).eq('id', T.company.id);
    expect((await api.post(`/posts/${post}/comments`, T.employee.token, { body: 'salut' })).status).toBe(403);
    await supabaseAdmin.from('companies').update({ allow_comments: true }).eq('id', T.company.id);
  });

  it('commentaire créé, compté dans le fil, et vide ou trop long refusé', async () => {
    const ok = await api.post(`/posts/${post}/comments`, T.employee.token, { body: 'Merci pour l’info' });
    expect(ok.status).toBe(201);
    expect(ok.body.canDelete).toBe(true); // c'est le sien
    expect((await api.post(`/posts/${post}/comments`, T.employee.token, { body: '   ' })).status).toBe(400);
    expect((await api.post(`/posts/${post}/comments`, T.employee.token, { body: 'x'.repeat(2001) })).status).toBe(400);

    const list = await api.get(`/posts/${post}/comments`, T.employee2.token);
    expect(list.body.items.find((c: { id: string }) => c.id === ok.body.id).canDelete).toBe(false); // pas le sien
    const feed = await api.get('/posts?scope=company&limit=50', T.employee.token);
    const card = [...feed.body.pinned, ...feed.body.items].find((x: { id: string }) => x.id === post);
    expect(card.commentCount).toBeGreaterThanOrEqual(1);
  });

  it('modération : employé non, manager de son magasin oui, manager d’un autre magasin non, RH oui', async () => {
    const byEmp = await createCommentDb(T, post, T.employee.id, 'commentaire de l’employé (magasin 1)');
    const byStore2 = await createCommentDb(T, post, T.employeeStore2.id, 'commentaire de l’employé (magasin 2)');

    expect((await api.del(`/comments/${byEmp}`, T.employee2.token)).status).toBe(403);   // collègue
    expect((await api.del(`/comments/${byStore2}`, T.manager.token)).status).toBe(403);  // autre magasin, post sans magasin
    expect((await api.del(`/comments/${byEmp}`, T.manager.token)).status).toBe(204);     // son magasin
    expect((await api.del(`/comments/${byStore2}`, T.hr.token)).status).toBe(204);       // RH
    expect((await api.del(`/comments/${byEmp}`, T.hr.token)).status).toBe(404);          // déjà supprimé

    const logs = await api.get('/audit-logs?action=comment.deleted&limit=50', T.hr.token);
    expect(logs.body.items.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Pagination du fil', () => {
  it('par curseur : ordre du plus récent au plus ancien, sans doublon ni trou', async () => {
    const P = await createTenant('pagination');
    try {
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) { // du plus ancien (i=0) au plus récent (i=4)
        ids.push(await createPostDb(P, { publishedAt: new Date(Date.now() - (10 - i) * 60_000).toISOString() }));
      }
      const newestFirst = [...ids].reverse();

      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 5; page++) {
        const res: any = await api.get(`/posts?scope=company&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, P.employee.token);
        expect(res.status).toBe(200);
        seen.push(...res.body.items.map((x: { id: string }) => x.id));
        cursor = res.body.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toEqual(newestFirst);
      expect((await api.get('/posts?cursor=n-importe-quoi', P.employee.token)).status).toBe(400);
    } finally {
      await deleteTenant(P);
    }
  });

  it('les publications épinglées ne sont renvoyées qu’avec la première page', async () => {
    const P = await createTenant('pinned');
    try {
      const pinned = await createPostDb(P, { pinned: true });
      await createPostDb(P);
      const first = await api.get('/posts?scope=company', P.employee.token);
      expect(first.body.pinned.map((x: { id: string }) => x.id)).toEqual([pinned]);
    } finally {
      await deleteTenant(P);
    }
  });
});

describe('Import CSV', () => {
  it('validation à blanc, puis création tout-ou-rien avec mots de passe temporaires ; un doublon bloque tout', async () => {
    const n = Date.now();
    const csv = `matricule;prenom;nom;telephone;role;code_magasin;rayon\nI${n}-1;Awa;Ndiaye;77 123 45 67;employe;${T.storeCode1};Rayon 1\nI${n}-2;Moussa;Diop;;manager;${T.storeCode1};\n`;

    const dry = await api.csv('/users/import?dryRun=true&countryCode=%2B221', T.hr.token, csv);
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ dryRun: true, valid: true, total: 2 });

    const real = await api.csv('/users/import?countryCode=%2B221', T.hr.token, csv);
    expect(real.status).toBe(201);
    expect(real.body.created).toBe(2);
    expect(real.body.credentials[0].temporaryPassword).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const again = await api.csv('/users/import?countryCode=%2B221', T.hr.token, csv);
    expect(again.status).toBe(422); // matricules déjà existants
    expect(again.body.error.details.totalErrors).toBeGreaterThanOrEqual(2);

    const roleHr = await api.csv('/users/import', T.hr.token, `matricule;prenom;nom;role\nH${n};a;b;rh\n`);
    expect(roleHr.status).toBe(422); // un admin RH ne s'importe pas en masse
  });
});

