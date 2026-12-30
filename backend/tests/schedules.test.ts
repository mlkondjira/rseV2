import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { createTenant, deleteTenant, Tenant } from './helpers';

/** Migration 006 : contraintes de la table `schedules` (et RLS si SUPABASE_ANON_KEY est renseignée). */
let A: Tenant;
let B: Tenant;
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const FK_VIOLATION = '23503';

/** Lundi de la semaine n (0 = 2 novembre 2026, un lundi). Une semaine différente par test : pas de collision d'unicité. */
const monday = (n: number) => new Date(Date.UTC(2026, 10, 2 + 7 * n)).toISOString().slice(0, 10);
let week = 0;
const nextWeek = () => monday(week++);

const row = (t: Tenant, extra: Record<string, unknown> = {}) => ({
  company_id: t.company.id, store_id: t.store1, department_id: t.dept1,
  week_start: nextWeek(), notes: 'Planning de la semaine', created_by: t.manager.id, ...extra,
});

beforeAll(async () => { A = await createTenant('schedA'); B = await createTenant('schedB'); });
afterAll(async () => { await deleteTenant(A); await deleteTenant(B); });

describe('Contraintes', () => {
  it('la semaine commence un lundi', async () => {
    expect((await supabaseAdmin.from('schedules').insert(row(A))).error).toBeNull();
    const tuesday = new Date(Date.UTC(2026, 10, 3)).toISOString().slice(0, 10);
    const { error } = await supabaseAdmin.from('schedules').insert(row(A, { week_start: tuesday }));
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it('un seul planning par équipe et par semaine ; le planning "magasin entier" est distinct', async () => {
    const w = nextWeek();
    expect((await supabaseAdmin.from('schedules').insert(row(A, { week_start: w }))).error).toBeNull();
    expect((await supabaseAdmin.from('schedules').insert(row(A, { week_start: w }))).error?.code).toBe(UNIQUE_VIOLATION);
    // autre rayon, même semaine : autorisé
    expect((await supabaseAdmin.from('schedules').insert(row(A, { week_start: w, department_id: A.dept2 }))).error).toBeNull();
    // magasin entier, même semaine : autorisé une fois seulement
    expect((await supabaseAdmin.from('schedules').insert(row(A, { week_start: w, department_id: null }))).error).toBeNull();
    expect((await supabaseAdmin.from('schedules').insert(row(A, { week_start: w, department_id: null }))).error?.code).toBe(UNIQUE_VIOLATION);
  });

  it('impossible de viser le magasin, le rayon ou l’auteur d’une autre entreprise', async () => {
    const store = await supabaseAdmin.from('schedules').insert(row(A, { store_id: B.store1, department_id: null }));
    const dept = await supabaseAdmin.from('schedules').insert(row(A, { department_id: B.dept1 }));
    const author = await supabaseAdmin.from('schedules').insert(row(A, { created_by: B.manager.id }));
    expect(store.error?.code).toBe(FK_VIOLATION);
    expect(dept.error?.code).toBe(FK_VIOLATION);
    expect(author.error?.code).toBe(FK_VIOLATION);
  });

  it('un rayon ne peut pas être rattaché au planning d’un autre magasin de la même entreprise', async () => {
    const { error } = await supabaseAdmin.from('schedules').insert(row(A, { store_id: A.store2, department_id: A.dept1 }));
    expect(error?.code).toBe(FK_VIOLATION);
  });

  it('le fichier doit être dans le dossier de l’entreprise et complet (chemin + type)', async () => {
    const foreign = await supabaseAdmin.from('schedules')
      .insert(row(A, { file_path: `${B.company.id}/x.pdf`, file_mime: 'application/pdf' }));
    expect(foreign.error?.code).toBe(CHECK_VIOLATION);

    const incomplete = await supabaseAdmin.from('schedules').insert(row(A, { file_path: `${A.company.id}/x.pdf` }));
    expect(incomplete.error?.code).toBe(CHECK_VIOLATION);

    const badMime = await supabaseAdmin.from('schedules')
      .insert(row(A, { file_path: `${A.company.id}/x.exe`, file_mime: 'application/x-msdownload' }));
    expect(badMime.error?.code).toBe(CHECK_VIOLATION);

    const ok = await supabaseAdmin.from('schedules')
      .insert(row(A, { file_path: `${A.company.id}/x.pdf`, file_mime: 'application/pdf', file_size_bytes: 120_000 }));
    expect(ok.error).toBeNull();
  });

  it('la date de publication suit le statut ; une publication vide est refusée', async () => {
    const { data } = await supabaseAdmin.from('schedules').insert(row(A)).select('id, status, published_at').single();
    expect(data).toMatchObject({ status: 'draft', published_at: null });

    const pub = await supabaseAdmin.from('schedules').update({ status: 'published' }).eq('id', data!.id).select('published_at').single();
    expect(pub.data!.published_at).not.toBeNull();

    const back = await supabaseAdmin.from('schedules').update({ status: 'draft' }).eq('id', data!.id).select('published_at').single();
    expect(back.data!.published_at).toBeNull();

    const empty = await supabaseAdmin.from('schedules').insert(row(A, { notes: null, status: 'published' }));
    expect(empty.error?.code).toBe(CHECK_VIOLATION);
  });
});

const url = process.env.SUPABASE_URL!;
const anonKey = process.env.SUPABASE_ANON_KEY;
const rls = anonKey ? describe : describe.skip;
const clientFor = (token: string) =>
  createClient(url, anonKey!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });

rls('RLS : qui voit quel planning', () => {
  let published: string; let draft: string; let otherTeam: string; let storeWide: string; let foreignCompany: string;

  beforeAll(async () => {
    const ins = async (r: Record<string, unknown>) =>
      (await supabaseAdmin.from('schedules').insert(r).select('id').single()).data!.id as string;
    published = await ins(row(A, { status: 'published' }));                                   // rayon 1
    draft = await ins(row(A, { status: 'draft' }));                                           // rayon 1, brouillon
    otherTeam = await ins(row(A, { status: 'published', department_id: A.dept2 }));           // rayon 2
    storeWide = await ins(row(A, { status: 'published', department_id: null }));              // magasin 1 entier
    foreignCompany = await ins(row(B, { status: 'published' }));
  });

  const idsSeenBy = async (token: string) =>
    ((await clientFor(token).from('schedules').select('id')).data ?? []).map((s) => s.id as string);

  it('employé du rayon 1 : le planning publié de son rayon et celui du magasin, ni brouillon, ni autre rayon, ni autre entreprise', async () => {
    const ids = await idsSeenBy(A.employee.token);
    expect(ids).toEqual(expect.arrayContaining([published, storeWide]));
    for (const hidden of [draft, otherTeam, foreignCompany]) expect(ids).not.toContain(hidden);
  });

  it('employé du magasin 2 : aucun planning du magasin 1', async () => {
    expect(await idsSeenBy(A.employeeStore2.token)).toEqual([]);
  });

  it('manager : tous les plannings de son magasin, brouillons compris, jamais ceux d’une autre entreprise', async () => {
    const ids = await idsSeenBy(A.manager.token);
    expect(ids).toEqual(expect.arrayContaining([published, draft, otherTeam, storeWide]));
    expect(ids).not.toContain(foreignCompany);
  });

  it('écriture : employé non ; manager seulement dans son magasin ; admin RH de A jamais chez B', async () => {
    const asEmployee = await clientFor(A.employee.token).from('schedules').insert(row(A));
    expect(asEmployee.error).not.toBeNull();

    const own = await clientFor(A.manager.token).from('schedules').insert(row(A, { department_id: A.dept2 }));
    expect(own.error).toBeNull();
    const otherStore = await clientFor(A.manager.token).from('schedules').insert(row(A, { store_id: A.store2, department_id: null }));
    expect(otherStore.error).not.toBeNull();

    const intoB = await clientFor(A.hr.token).from('schedules').insert(row(B));
    expect(intoB.error).not.toBeNull();
  });
});
