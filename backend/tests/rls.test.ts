import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { createPostDb, createTenant, createUserDb, deleteTenant, Tenant, tokenFor } from './helpers';

/**
 * Couche 3 : la RLS de Postgres, interrogée DIRECTEMENT (comme le ferait quelqu'un qui détournerait la clé "anon"
 * et son propre jeton), sans passer par notre API. Nécessite SUPABASE_ANON_KEY (voir .env.test.example).
 */
const url = process.env.SUPABASE_URL!;
const anonKey = process.env.SUPABASE_ANON_KEY;
const suite = anonKey ? describe : describe.skip;

const clientFor = (token: string) =>
  createClient(url, anonKey!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });

suite('RLS : accès direct à la base avec le jeton d’un employé', () => {
  let A: Tenant;
  let B: Tenant;
  let postA: string;
  let postB: string;
  let team2: string;

  beforeAll(async () => {
    A = await createTenant('rlsA');
    B = await createTenant('rlsB');
    postA = await createPostDb(A, { scope: 'company' });
    postB = await createPostDb(B, { scope: 'company' });
    team2 = await createPostDb(A, { scope: 'team', storeId: A.store1, departmentId: A.dept2 });
    await supabaseAdmin.from('audit_logs').insert([
      { company_id: A.company.id, action: 'test.rls_a' }, { company_id: B.company.id, action: 'test.rls_b' },
    ]);
  });
  afterAll(async () => { await deleteTenant(A); await deleteTenant(B); });

  it('un employé ne lit que les publications qui lui sont destinées, jamais celles d’une autre entreprise', async () => {
    const { data, error } = await clientFor(A.employee.token).from('posts').select('id, company_id');
    expect(error).toBeNull();
    const ids = data!.map((p) => p.id);
    expect(ids).toContain(postA);
    expect(ids).not.toContain(postB);
    expect(ids).not.toContain(team2); // rayon d'un collègue
    expect(data!.every((p) => p.company_id === A.company.id)).toBe(true);
  });

  it('le hash du mot de passe et le jeton de version sont inaccessibles', async () => {
    const c = clientFor(A.employee.token);
    expect((await c.from('users').select('password_hash')).error).not.toBeNull();
    expect((await c.from('users').select('token_version')).error).not.toBeNull();
    const { data } = await c.from('users').select('id, company_id');
    expect(data!.every((u) => u.company_id === A.company.id)).toBe(true);
  });

  it('codes OTP et tables internes inaccessibles', async () => {
    const c = clientFor(A.hr.token);
    expect((await c.from('otp_codes').select('id')).error).not.toBeNull();
  });

  it('journal d’audit : invisible pour un employé, limité à son entreprise pour un admin RH', async () => {
    const emp = await clientFor(A.employee.token).from('audit_logs').select('action');
    expect(emp.data ?? []).toHaveLength(0);

    const hr = await clientFor(A.hr.token).from('audit_logs').select('action, company_id');
    const actions = (hr.data ?? []).map((l) => l.action);
    expect(actions).toContain('test.rls_a');
    expect(actions).not.toContain('test.rls_b');
  });

  it('écriture : un employé ne publie pas ; un admin RH ne publie pas chez une autre entreprise', async () => {
    const asEmployee = await clientFor(A.employee.token).from('posts')
      .insert({ company_id: A.company.id, author_id: A.employee.id, scope: 'company', body: 'x' });
    expect(asEmployee.error).not.toBeNull();

    const intoB = await clientFor(A.hr.token).from('posts')
      .insert({ company_id: B.company.id, author_id: A.hr.id, scope: 'company', body: 'x' });
    expect(intoB.error).not.toBeNull();
  });

  it('un jeton encore valide ne donne plus rien dès que l’employé est désactivé', async () => {
    const u = await createUserDb(A, { storeId: A.store1, key: 'rlsoff' });
    const c = clientFor(u.token);
    expect(((await c.from('posts').select('id')).data ?? []).length).toBeGreaterThan(0);

    await supabaseAdmin.from('users').update({ status: 'offboarded' }).eq('id', u.id);
    expect((await c.from('posts').select('id')).data ?? []).toHaveLength(0);
  });

  it('un jeton falsifié (mauvais secret) est rejeté par PostgREST', async () => {
    const forged = tokenFor({ id: A.hr.id, companyId: A.company.id, role: 'hr_admin' }).slice(0, -4) + 'AAAA';
    const { data } = await clientFor(forged).from('posts').select('id');
    expect(data ?? []).toHaveLength(0);
  });
});
