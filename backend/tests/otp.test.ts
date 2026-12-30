import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from '../src/lib/supabase';
import { api, createTenant, createUserDb, deleteTenant, PASSWORD, Tenant } from './helpers';

// Nécessite OTP_PEPPER et SMS_PROVIDER=console (voir .env.test.example) : le code est alors affiché dans les logs
const enabled = !!process.env.OTP_PEPPER && process.env.SMS_PROVIDER === 'console';
const suite = enabled ? describe : describe.skip;

suite('Connexion par téléphone (OTP)', () => {
  let A: Tenant;
  let B: Tenant;
  const sent: Array<{ phone: string; code: string }> = [];

  beforeAll(async () => {
    A = await createTenant('otpA');
    B = await createTenant('otpB');
    // Capture des "SMS" : l'envoi console écrit `[OTP DEV] +221... -> 123456`
    vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => {
      const m = /^\[OTP DEV\] (\+\d+) -> (\d{6})$/.exec(String(args[0]));
      if (m) sent.push({ phone: m[1], code: m[2] });
    });
  });
  afterEach(() => { sent.length = 0; });
  afterAll(async () => { vi.restoreAllMocks(); await deleteTenant(A); await deleteTenant(B); });

  const request = (u: { phone: string }, company = A.company.code) =>
    api.post('/auth/otp/request', undefined, { companyCode: company, phone: u.phone });
  const verify = (u: { phone: string }, code: string, company = A.company.code) =>
    api.post('/auth/otp/verify', undefined, { companyCode: company, phone: u.phone, code });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const codeSentTo = async (phone: string): Promise<string | null> => {
    for (let i = 0; i < 40; i++) { // l'envoi se fait en arrière-plan
      const m = sent.find((s) => s.phone === phone);
      if (m) return m.code;
      await wait(50);
    }
    return null;
  };
  const wrongCodeFor = (code: string) => (code === '000000' ? '111111' : '000000');

  it('parcours complet : demande, code reçu, connexion ; le jeton ouvre l’API', async () => {
    const u = await createUserDb(A, { key: 'otp1' });
    const req = await request(u);
    expect(req.status).toBe(202);
    expect(req.body).toMatchObject({ sent: true, resendAfterSec: 30, expiresInSec: 300 });

    const code = await codeSentTo(u.phone);
    expect(code).toMatch(/^\d{6}$/);
    const ok = await verify(u, code!);
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ id: u.id, companyId: A.company.id });
    expect((await api.get('/posts', ok.body.accessToken)).status).toBe(200);
  });

  it('le code est à usage unique', async () => {
    const u = await createUserDb(A, { key: 'otp2' });
    await request(u);
    const code = (await codeSentTo(u.phone))!;
    expect((await verify(u, code)).status).toBe(200);
    const again = await verify(u, code);
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe('AUTH_OTP_INVALID');
  });

  it('5 mauvais essais grillent le code (même le bon code est ensuite refusé)', async () => {
    const u = await createUserDb(A, { key: 'otp3' });
    await request(u);
    const code = (await codeSentTo(u.phone))!;
    const wrong = wrongCodeFor(code);
    for (let i = 0; i < 4; i++) expect((await verify(u, wrong)).status).toBe(401);
    const fifth = await verify(u, wrong);
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('AUTH_OTP_LOCKED');
    expect((await verify(u, code)).status).toBe(401);
  });

  it('numéro inconnu, autre entreprise ou compte désactivé : même réponse, et AUCUN message envoyé', async () => {
    const known = await createUserDb(A, { key: 'otp4' });
    const offboarded = await createUserDb(A, { key: 'otp5', status: 'offboarded' });
    const ofB = await createUserDb(B, { key: 'otp6' });

    const reference = await request(known);
    await codeSentTo(known.phone);
    sent.length = 0;

    const unknown = await request({ phone: '+221700000000' });
    const off = await request(offboarded);
    const cross = await request(ofB, A.company.code); // numéro de B avec le code de A
    for (const r of [unknown, off, cross]) {
      expect(r.status).toBe(202);
      expect(r.body).toEqual(reference.body); // indiscernable : pas d'énumération
    }
    await wait(400);
    expect(sent).toHaveLength(0);

    expect((await verify(offboarded, '123456')).status).toBe(401);
    expect((await verify(ofB, '123456')).status).toBe(401);
  });

  it('délai de 30 s entre deux envois : le 2e est ignoré en silence', async () => {
    const u = await createUserDb(A, { key: 'otp7' });
    await request(u);
    await codeSentTo(u.phone);
    sent.length = 0;
    expect((await request(u)).status).toBe(202);
    await wait(400);
    expect(sent).toHaveLength(0);
  });

  it('le code n’est jamais stocké en clair', async () => {
    const u = await createUserDb(A, { key: 'otp8' });
    await request(u);
    const code = (await codeSentTo(u.phone))!;
    const { data } = await supabaseAdmin.from('otp_codes').select('code_hash').eq('user_id', u.id).single();
    expect(data!.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(data!.code_hash).not.toContain(code);
  });

  it('se connecter par téléphone invalide le mot de passe temporaire connu des RH', async () => {
    const u = await createUserDb(A, { key: 'otp9', mustChange: true, password: PASSWORD });
    await request(u);
    const ok = await verify(u, (await codeSentTo(u.phone))!);
    expect(ok.status).toBe(200);
    expect(ok.body.mustChangePassword).toBe(false);
    expect((await api.get('/posts', ok.body.accessToken)).status).toBe(200); // pas bloqué par "changer le mot de passe"
    const pw = await api.post('/auth/login', undefined, { companyCode: A.company.code, employeeNumber: u.employeeNumber, password: PASSWORD });
    expect(pw.status).toBe(401);
  });

  it('format du numéro ou du code invalide : refusé avant tout envoi', async () => {
    expect((await api.post('/auth/otp/request', undefined, { companyCode: A.company.code, phone: '771234567' })).status).toBe(400);
    expect((await api.post('/auth/otp/verify', undefined, { companyCode: A.company.code, phone: '+221771234567', code: '12ab56' })).status).toBe(400);
  });
});
