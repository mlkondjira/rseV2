import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { api, createTenant, deleteTenant, PASSWORD, Tenant } from './helpers';

let T: Tenant;
beforeAll(async () => { T = await createTenant('auth'); });
afterAll(async () => { await deleteTenant(T); });

const login = (employeeNumber: string, password: string, companyCode = T.company.code) =>
  api.post('/auth/login', undefined, { companyCode, employeeNumber, password });

describe('Connexion par matricule', () => {
  it('réussit (code entreprise insensible à la casse) et ne renvoie jamais de secret', async () => {
    const res = await login(T.employee.employeeNumber, PASSWORD, T.company.code.toLowerCase());
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ id: T.employee.id, role: 'employee', companyId: T.company.id });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password_hash|passwordHash/);
  });

  it('mauvais mot de passe et matricule inconnu : même réponse (pas d’énumération)', async () => {
    const wrong = await login(T.employee.employeeNumber, 'Mauvais-1');
    const unknown = await login('N-EXISTE-PAS', 'Mauvais-1');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it('5 échecs verrouillent le compte (même avec le bon mot de passe) jusqu’au déverrouillage par les RH', async () => {
    const u = T.employee2;
    for (let i = 0; i < 5; i++) expect((await login(u.employeeNumber, 'Mauvais-1')).status).toBe(401);

    const locked = await login(u.employeeNumber, PASSWORD);
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('AUTH_LOCKED');

    expect((await api.post(`/users/${u.id}/unlock`, T.hr.token)).status).toBe(200);
    expect((await login(u.employeeNumber, PASSWORD)).status).toBe(200);

    const logs = await api.get(`/audit-logs?targetId=${u.id}&limit=50`, T.hr.token);
    const actions = logs.body.items.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login_failed', 'auth.account_locked', 'user.unlocked']));
  });
});

describe('Offboarding : révocation instantanée', () => {
  it('un employé désactivé perd l’accès avec son token encore valide, puis revient avec un mot de passe temporaire', async () => {
    const u = T.employeeStore2;
    expect((await api.get('/posts', u.token)).status).toBe(200);

    const off = await api.patch(`/users/${u.id}/status`, T.hr.token, { status: 'offboarded' });
    expect(off.status).toBe(200);

    const after = await api.get('/posts', u.token); // même token, non expiré
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');

    const relogin = await login(u.employeeNumber, PASSWORD);
    expect(relogin.status).toBe(401);
    expect(relogin.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');

    // Retour de l'employé : l'ancien mot de passe ne marche plus, un temporaire est émis
    const back = await api.patch(`/users/${u.id}/status`, T.hr.token, { status: 'active' });
    expect(back.status).toBe(200);
    const temp = back.body.temporaryPassword as string;
    expect(temp).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await login(u.employeeNumber, PASSWORD)).status).toBe(401);

    const first = await login(u.employeeNumber, temp);
    expect(first.status).toBe(200);
    expect(first.body.mustChangePassword).toBe(true);
    const blocked = await api.get('/posts', first.body.accessToken);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await api.post('/auth/change-password', first.body.accessToken, { currentPassword: temp, newPassword: 'Nouveau-Pass-2' });
    expect(changed.status).toBe(200);
    expect((await api.get('/posts', first.body.accessToken)).body.error.code).toBe('AUTH_TOKEN_REVOKED'); // ancien token révoqué
    expect((await api.get('/posts', changed.body.accessToken)).status).toBe(200);
  });

  it('la réinitialisation du mot de passe par les RH révoque les sessions en cours', async () => {
    const u = T.employee;
    expect((await api.get('/posts', u.token)).status).toBe(200);
    const reset = await api.post(`/users/${u.id}/reset-password`, T.hr.token);
    expect(reset.status).toBe(200);
    expect(reset.body.temporaryPassword).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await api.get('/posts', u.token)).body.error.code).toBe('AUTH_TOKEN_REVOKED');
  });

  it('un admin RH ne peut pas se désactiver lui-même', async () => {
    const res = await api.patch(`/users/${T.hr.id}/status`, T.hr.token, { status: 'offboarded' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CANNOT_CHANGE_OWN_STATUS');
  });

  it('la fiche d’un employé ne contient jamais le hash du mot de passe', async () => {
    const res = await api.get(`/users/${T.manager.id}`, T.hr.token);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password_hash|passwordHash|token_version/);
  });
});

describe('Journal d’audit : immuable', () => {
  it('modification et suppression refusées par la base, même avec la clé service', async () => {
    const { data, error } = await supabaseAdmin.from('audit_logs')
      .insert({ company_id: T.company.id, action: 'test.immutable' }).select('id').single();
    expect(error).toBeNull();

    const upd = await supabaseAdmin.from('audit_logs').update({ action: 'test.falsifie' }).eq('id', data!.id);
    const del = await supabaseAdmin.from('audit_logs').delete().eq('id', data!.id);
    expect(upd.error?.message).toMatch(/ajout seul/);
    expect(del.error?.message).toMatch(/ajout seul/);

    const { data: still } = await supabaseAdmin.from('audit_logs').select('action').eq('id', data!.id).single();
    expect(still?.action).toBe('test.immutable');
  });

  it('les actions sensibles sont tracées avec leur auteur', async () => {
    const logs = await api.get('/audit-logs?action=user.&limit=100', T.hr.token);
    const statusChange = logs.body.items.find((l: { action: string; metadata?: { to?: string } }) => l.action === 'user.status_changed' && l.metadata?.to === 'offboarded');
    expect(statusChange).toBeDefined();
    expect(statusChange.actor.id).toBe(T.hr.id);
    expect(statusChange.metadata).toMatchObject({ from: 'active', to: 'offboarded' });
  });
});
