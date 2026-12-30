import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { app } from '../src/app';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/lib/supabase';
import type { UserRole } from '../src/types/roles';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';

export const API = '/api/v1';
export const PASSWORD = 'Password-1';

export interface Actor {
  id: string; companyId: string; role: UserRole; employeeNumber: string; phone: string; token: string;
}
export interface Tenant {
  company: { id: string; code: string };
  store1: string; store2: string; storeCode1: string; storeCode2: string;
  dept1: string; dept2: string;                 // les deux rayons sont dans le magasin 1
  hr: Actor; manager: Actor;                    // manager du magasin 1
  employee: Actor;                              // magasin 1, rayon 1
  employee2: Actor;                             // magasin 1, rayon 2
  employeeStore2: Actor;                        // magasin 2, sans rayon
}

let cachedHash: string | undefined;
const defaultHash = async () => (cachedHash ??= await hashPassword(PASSWORD));
const tag = () => randomBytes(3).toString('hex');
export const randomPhone = () => `+2217${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

async function must<T>(label: string, q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error || data === null) throw new Error(`seed ${label} : ${error?.message ?? 'aucune donnée'}`);
  return data;
}

export const tokenFor = (u: { id: string; companyId: string | null; role: UserRole; tokenVersion?: number }) =>
  signAccessToken({ id: u.id, company_id: u.companyId, role: u.role, token_version: u.tokenVersion ?? 0 });

/** Token au format valide mais aux revendications falsifiées (secret connu : on teste la défense en profondeur). */
export const forgeToken = (claims: Record<string, unknown>) =>
  jwt.sign({ role: 'authenticated', tv: 0, ...claims }, env.JWT_SECRET, {
    algorithm: 'HS256', audience: 'authenticated', issuer: env.JWT_ISSUER, expiresIn: '5m',
  });

export async function createUserDb(
  t: { company: { id: string } },
  o: {
    role?: UserRole; storeId?: string | null; departmentId?: string | null; key?: string; password?: string;
    mustChange?: boolean; phone?: string; status?: 'active' | 'suspended' | 'offboarded'; employeeNumber?: string;
  } = {},
): Promise<Actor> {
  const id = randomUUID();
  const role = o.role ?? 'employee';
  const employeeNumber = o.employeeNumber ?? `${(o.key ?? 'U').toUpperCase()}-${tag()}`;
  const phone = o.phone ?? randomPhone();
  await must('user', supabaseAdmin.from('users').insert({
    id, company_id: t.company.id, employee_number: employeeNumber, first_name: o.key ?? 'User', last_name: 'Test',
    phone, role, store_id: o.storeId ?? null, department_id: o.departmentId ?? null,
    password_hash: o.password ? await hashPassword(o.password) : await defaultHash(),
    must_change_password: o.mustChange ?? false, status: o.status ?? 'active',
  }).select('id').single());
  return { id, companyId: t.company.id, role, employeeNumber, phone, token: tokenFor({ id, companyId: t.company.id, role }) };
}

export async function createTenant(label: string): Promise<Tenant> {
  const tg = tag();
  const code = `T${tg}`.toUpperCase();
  const company = await must<{ id: string; code: string }>('company',
    supabaseAdmin.from('companies').insert({ name: `Test ${label}`, code }).select('id, code').single());

  const stores = await must<Array<{ id: string; code: string }>>('stores', supabaseAdmin.from('stores').insert([
    { company_id: company.id, name: 'Magasin 1', code: `S1${tg}` },
    { company_id: company.id, name: 'Magasin 2', code: `S2${tg}` },
  ]).select('id, code'));
  const s1 = stores.find((s) => s.code === `S1${tg}`)!;
  const s2 = stores.find((s) => s.code === `S2${tg}`)!;

  const depts = await must<Array<{ id: string; name: string }>>('departments', supabaseAdmin.from('departments').insert([
    { company_id: company.id, store_id: s1.id, name: 'Rayon 1' },
    { company_id: company.id, store_id: s1.id, name: 'Rayon 2' },
  ]).select('id, name'));
  const d1 = depts.find((d) => d.name === 'Rayon 1')!;
  const d2 = depts.find((d) => d.name === 'Rayon 2')!;

  const t = { company };
  return {
    company, store1: s1.id, store2: s2.id, storeCode1: s1.code, storeCode2: s2.code, dept1: d1.id, dept2: d2.id,
    hr: await createUserDb(t, { role: 'hr_admin', key: 'hr' }),
    manager: await createUserDb(t, { role: 'store_manager', storeId: s1.id, key: 'mgr' }),
    employee: await createUserDb(t, { storeId: s1.id, departmentId: d1.id, key: 'emp' }),
    employee2: await createUserDb(t, { storeId: s1.id, departmentId: d2.id, key: 'emp2' }),
    employeeStore2: await createUserDb(t, { storeId: s2.id, key: 'emps2' }),
  };
}

/** Supprime l'entreprise : tout le reste part en cascade (le journal d'audit, volontairement immuable, est conservé). */
export async function deleteTenant(t?: Tenant) {
  if (t) await supabaseAdmin.from('companies').delete().eq('id', t.company.id);
}

export async function createPostDb(t: Tenant, o: {
  scope?: 'company' | 'store' | 'team'; storeId?: string; departmentId?: string; authorId?: string; title?: string;
  body?: string; allowComments?: boolean; publishedAt?: string; expiresAt?: string;
  status?: 'draft' | 'published' | 'archived'; pinned?: boolean;
} = {}): Promise<string> {
  const row = await must<{ id: string }>('post', supabaseAdmin.from('posts').insert({
    company_id: t.company.id, author_id: o.authorId ?? t.hr.id, scope: o.scope ?? 'company',
    store_id: o.storeId ?? null, department_id: o.departmentId ?? null, title: o.title ?? null, body: o.body ?? 'Contenu',
    allow_comments: o.allowComments ?? true, status: o.status ?? 'published', is_pinned: o.pinned ?? false,
    published_at: o.publishedAt ?? new Date(Date.now() - 60_000).toISOString(), expires_at: o.expiresAt ?? null,
  }).select('id').single());
  return row.id;
}

export async function createCommentDb(t: Tenant, postId: string, authorId: string, body = 'Un commentaire'): Promise<string> {
  const row = await must<{ id: string }>('comment', supabaseAdmin.from('comments')
    .insert({ company_id: t.company.id, post_id: postId, author_id: authorId, body }).select('id').single());
  return row.id;
}

type Req = request.Test;
const withAuth = (r: Req, token?: string) => (token ? r.set('Authorization', `Bearer ${token}`) : r);
const withBody = (r: Req, body?: object) => (body === undefined ? r : r.send(body));

/** Client HTTP de test : appelle directement l'application Express (sans ouvrir de port). */
export const api = {
  get: (path: string, token?: string) => withAuth(request(app).get(API + path), token),
  post: (path: string, token?: string, body?: object) => withBody(withAuth(request(app).post(API + path), token), body),
  put: (path: string, token?: string, body?: object) => withBody(withAuth(request(app).put(API + path), token), body),
  patch: (path: string, token?: string, body?: object) => withBody(withAuth(request(app).patch(API + path), token), body),
  del: (path: string, token?: string) => withAuth(request(app).delete(API + path), token),
  csv: (path: string, token: string, csv: string) =>
    withAuth(request(app).post(API + path), token).set('Content-Type', 'text/csv').send(csv),
};

/** Identifiants des publications d'une réponse de fil (épinglées + normales). */
export const feedIds = (res: { body: { pinned: Array<{ id: string }>; items: Array<{ id: string }> } }) =>
  [...res.body.pinned, ...res.body.items].map((p) => p.id);
