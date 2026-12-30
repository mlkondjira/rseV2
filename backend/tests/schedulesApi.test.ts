import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { api, createTenant, createUserDb, deleteTenant, Tenant } from './helpers';

let A: Tenant;
let B: Tenant;
// Lundi 2 novembre 2026 + n semaines : une semaine par test, pas de collision d'unicité
const monday = (n: number) => new Date(Date.UTC(2026, 10, 2 + 7 * n)).toISOString().slice(0, 10);
const week = { team: monday(0), conflict: monday(1), store: monday(2), hr: monday(3), foreign: monday(4), misc: monday(5) };
let teamSchedule: string;

beforeAll(async () => { A = await createTenant('schedApiA'); B = await createTenant('schedApiB'); });
afterAll(async () => { await deleteTenant(A); await deleteTenant(B); });

const ids = (res: { body: { items: Array<{ id: string }> } }) => res.body.items.map((s) => s.id);

describe('Droits de création', () => {
  it('un employé ne crée pas de planning', async () => {
    const res = await api.post('/schedules', A.employee.token, { weekStart: week.team, departmentId: A.dept1, notes: 'x' });
    expect(res.status).toBe(403);
  });

  it('un manager crée pour son magasin (magasin déduit du rayon), pas pour un autre magasin', async () => {
    const ok = await api.post('/schedules', A.manager.token, { weekStart: week.team, departmentId: A.dept1, notes: 'Lundi : matin' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'draft', teamName: 'Rayon 1', departmentId: A.dept1, storeId: A.store1 });
    teamSchedule = ok.body.id;

    const other = await api.post('/schedules', A.manager.token, { weekStart: week.misc, storeId: A.store2, notes: 'x' });
    expect(other.status).toBe(403);
    expect((await api.post('/schedules', A.hr.token, { weekStart: week.hr, storeId: A.store2, notes: 'RH' })).status).toBe(201);
  });

  it('la semaine doit commencer un lundi ; un seul planning par équipe et par semaine', async () => {
    const tuesday = new Date(Date.UTC(2026, 10, 3)).toISOString().slice(0, 10);
    expect((await api.post('/schedules', A.manager.token, { weekStart: tuesday, departmentId: A.dept1, notes: 'x' })).status).toBe(400);

    const body = { weekStart: week.conflict, departmentId: A.dept1, notes: 'x' };
    expect((await api.post('/schedules', A.manager.token, body)).status).toBe(201);
    const dup = await api.post('/schedules', A.manager.token, body);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SCHEDULE_EXISTS');
  });

  it('publier un planning vide est refusé', async () => {
    const res = await api.post('/schedules', A.manager.token, { weekStart: week.misc, departmentId: A.dept2, publish: true });
    expect(res.status).toBe(400);
  });
});

describe('Visibilité', () => {
  it('un brouillon est invisible pour les employés, visible pour le manager et les RH', async () => {
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.employee.token))).not.toContain(teamSchedule);
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.manager.token))).toContain(teamSchedule);
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.hr.token))).toContain(teamSchedule);
  });

  it('une fois publié : le rayon concerné le voit, pas l’autre rayon ni l’autre magasin', async () => {
    const pub = await api.patch(`/schedules/${teamSchedule}`, A.manager.token, { status: 'published' });
    expect(pub.status).toBe(200);
    expect(pub.body.status).toBe('published');
    expect(pub.body.publishedAt).not.toBeNull();

    expect(ids(await api.get(`/schedules?week=${week.team}`, A.employee.token))).toContain(teamSchedule);
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.employee2.token))).not.toContain(teamSchedule);
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.employeeStore2.token))).not.toContain(teamSchedule);
  });

  it('un planning "magasin entier" est vu par tout le personnel de ce magasin', async () => {
    const res = await api.post('/schedules', A.manager.token, { weekStart: week.store, notes: 'Fermeture exceptionnelle', publish: true });
    expect(res.status).toBe(201);
    expect(res.body.departmentId).toBeNull();
    for (const u of [A.employee, A.employee2, A.manager]) {
      expect(ids(await api.get(`/schedules?week=${week.store}`, u.token))).toContain(res.body.id);
    }
    expect(ids(await api.get(`/schedules?week=${week.store}`, A.employeeStore2.token))).not.toContain(res.body.id);
  });

  it('n’importe quel jour de la semaine désigne la même semaine', async () => {
    const wednesday = new Date(Date.UTC(2026, 10, 4)).toISOString().slice(0, 10);
    const res = await api.get(`/schedules?week=${wednesday}`, A.employee.token);
    expect(res.body.week).toBe(week.team);
    expect(ids(res)).toContain(teamSchedule);
  });
});

describe('Modification et suppression', () => {
  it('dépublier retire le planning aux employés', async () => {
    await api.patch(`/schedules/${teamSchedule}`, A.manager.token, { status: 'draft' });
    expect(ids(await api.get(`/schedules?week=${week.team}`, A.employee.token))).not.toContain(teamSchedule);
  });

  it('un manager d’un autre magasin ne le voit pas (404) ; les employés ne modifient rien', async () => {
    const m2 = await createUserDb(A, { role: 'store_manager', storeId: A.store2, key: 'mgr2' });
    expect((await api.patch(`/schedules/${teamSchedule}`, m2.token, { notes: 'piraté' })).status).toBe(404);
    expect((await api.del(`/schedules/${teamSchedule}`, m2.token)).status).toBe(404);
    expect((await api.patch(`/schedules/${teamSchedule}`, A.employee.token, { notes: 'x' })).status).toBe(403);
  });

  it('suppression par le manager du magasin, tracée dans le journal', async () => {
    const created = await api.post('/schedules', A.manager.token, { weekStart: monday(6), departmentId: A.dept1, notes: 'à supprimer' });
    expect((await api.del(`/schedules/${created.body.id}`, A.manager.token)).status).toBe(204);
    expect((await api.del(`/schedules/${created.body.id}`, A.manager.token)).status).toBe(404);
    const logs = await api.get('/audit-logs?action=schedule.&limit=100', A.hr.token);
    const actions = logs.body.items.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['schedule.created', 'schedule.updated', 'schedule.deleted']));
  });
});

describe('Cloisonnement entre entreprises', () => {
  it('rien de B n’est visible, modifiable ou ciblable par A', async () => {
    const { data } = await supabaseAdmin.from('schedules').insert({
      company_id: B.company.id, store_id: B.store1, department_id: B.dept1, week_start: week.foreign,
      notes: 'secret de B', status: 'published', created_by: B.manager.id,
    }).select('id').single();
    const bId = data!.id as string;

    for (const u of [A.hr, A.manager, A.employee]) {
      expect(ids(await api.get(`/schedules?week=${week.foreign}`, u.token))).not.toContain(bId);
    }
    expect((await api.patch(`/schedules/${bId}`, A.hr.token, { notes: 'piraté' })).status).toBe(404);
    expect((await api.del(`/schedules/${bId}`, A.hr.token)).status).toBe(404);

    const dept = await api.post('/schedules', A.hr.token, { weekStart: week.misc, departmentId: B.dept1, notes: 'x' });
    expect(dept.status).toBe(400);
    expect(dept.body.error.code).toBe('INVALID_TARGET');

    const file = await api.post('/schedules', A.hr.token, {
      weekStart: week.misc, storeId: A.store1,
      file: { storagePath: `${B.company.id}/x.pdf`, mimeType: 'application/pdf', sizeBytes: 1000 },
    });
    expect(file.status).toBe(400);
    expect(file.body.error.code).toBe('INVALID_MEDIA_PATH');

    const { data: still } = await supabaseAdmin.from('schedules').select('notes').eq('id', bId).single();
    expect(still!.notes).toBe('secret de B');
  });
});
