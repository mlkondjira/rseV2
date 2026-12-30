import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { generateTempPassword, hashPassword } from '../utils/password';
import type { AuthContext, UserRole } from '../types/roles';
import { audit } from './audit.service';
import { kickUser } from '../realtime/realtime';
import type {
  CreateUserInput, DirectoryQuery, ListUsersQuery, UpdateUserInput, UserStatus,
} from '../validators/user.validator';

// password_hash et token_version ne sont JAMAIS sélectionnés pour être renvoyés
const HR_COLS =
  'id, employee_number, first_name, last_name, phone, job_title, role, status, store_id, department_id, must_change_password, last_login_at, locked_until, created_at';

interface UserRow {
  id: string; employee_number: string | null; first_name: string; last_name: string;
  phone: string | null; job_title: string | null; role: UserRole; status: UserStatus;
  store_id: string | null; department_id: string | null; must_change_password: boolean;
  last_login_at: string | null; locked_until: string | null; created_at: string;
}

const toDto = (u: UserRow) => ({
  id: u.id,
  employeeNumber: u.employee_number,
  firstName: u.first_name,
  lastName: u.last_name,
  phone: u.phone,
  jobTitle: u.job_title,
  role: u.role,
  status: u.status,
  storeId: u.store_id,
  departmentId: u.department_id,
  mustChangePassword: u.must_change_password,
  lastLoginAt: u.last_login_at,
  isLocked: !!u.locked_until && new Date(u.locked_until) > new Date(),
  createdAt: u.created_at,
});

/** Erreur SQL => erreur API propre (doublons de matricule / téléphone). */
function mapWriteError(error: { code?: string; message?: string }): AppError {
  if (error.code === '23505') {
    return error.message?.includes('phone')
      ? new AppError(409, 'PHONE_TAKEN', 'Ce numéro de téléphone est déjà utilisé.')
      : new AppError(409, 'EMPLOYEE_NUMBER_TAKEN', 'Ce matricule existe déjà.');
  }
  console.error(error);
  return new AppError(500, 'INTERNAL', 'Erreur interne.');
}

/**
 * Charge un utilisateur DANS le tenant de l'admin : un id appartenant à une autre
 * entreprise renvoie 404, exactement comme un id inexistant.
 */
async function getUserRow(companyId: string, id: string): Promise<UserRow> {
  const { data } = await supabaseAdmin
    .from('users').select(HR_COLS).eq('id', id).eq('company_id', companyId).maybeSingle();
  if (!data) throw new AppError(404, 'USER_NOT_FOUND', 'Employé introuvable.');
  return data as unknown as UserRow;
}

/** Vérifie magasin/rayon dans le tenant ; le magasin est déduit du rayon (cohérence garantie). */
async function resolveOrg(
  companyId: string,
  t: { storeId: string | null; departmentId: string | null },
): Promise<{ storeId: string | null; departmentId: string | null }> {
  if (t.departmentId) {
    const { data: dept } = await supabaseAdmin
      .from('departments').select('id, store_id')
      .eq('id', t.departmentId).eq('company_id', companyId).maybeSingle();
    if (!dept) throw new AppError(400, 'INVALID_TARGET', 'Rayon introuvable.');
    if (t.storeId && t.storeId !== dept.store_id) {
      throw new AppError(400, 'INVALID_TARGET', "Ce rayon n'appartient pas à ce magasin.");
    }
    return { storeId: dept.store_id, departmentId: dept.id };
  }
  if (t.storeId) {
    const { data: store } = await supabaseAdmin
      .from('stores').select('id').eq('id', t.storeId).eq('company_id', companyId).maybeSingle();
    if (!store) throw new AppError(400, 'INVALID_TARGET', 'Magasin introuvable.');
    return { storeId: store.id, departmentId: null };
  }
  return { storeId: null, departmentId: null };
}

/** Garde-fou : une entreprise ne doit jamais se retrouver sans Admin RH actif. */
async function assertNotLastHrAdmin(companyId: string, excludeUserId: string) {
  const { count } = await supabaseAdmin
    .from('users').select('id', { count: 'exact', head: true })
    .eq('company_id', companyId).eq('role', 'hr_admin').eq('status', 'active').neq('id', excludeUserId);
  if (!count) {
    throw new AppError(409, 'LAST_HR_ADMIN', 'Il doit rester au moins un Admin RH actif.');
  }
}

// ----------------------------------------------------------------------------
// Onboarding
// ----------------------------------------------------------------------------
export async function createUser(auth: AuthContext, input: CreateUserInput) {
  const companyId = auth.companyId!; // company_id vient de req.auth, jamais du client
  const org = await resolveOrg(companyId, { storeId: input.storeId ?? null, departmentId: input.departmentId ?? null });
  if (input.role === 'hr_admin' && (org.storeId || org.departmentId)) {
    throw new AppError(400, 'INVALID_TARGET', 'Un Admin RH gère toute l’entreprise et ne peut pas être affecté à un magasin ou à un rayon.');
  }
  if (input.role === 'store_manager' && !org.storeId) {
    throw new AppError(400, 'STORE_REQUIRED', 'Un manager doit être rattaché à un magasin.');
  }

  const temporaryPassword = generateTempPassword();
  const { data, error } = await supabaseAdmin
    .from('users')
    .insert({
      company_id: companyId,
      employee_number: input.employeeNumber,
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone ?? null,
      job_title: input.jobTitle ?? null,
      role: input.role,
      store_id: org.storeId,
      department_id: org.departmentId,
      password_hash: await hashPassword(temporaryPassword),
      must_change_password: true, // changement obligatoire à la 1re connexion
    })
    .select(HR_COLS)
    .single();
  if (error || !data) throw mapWriteError(error ?? {});

  await audit({
    companyId, actor: auth, action: 'user.created', targetType: 'user', targetId: (data as unknown as UserRow).id,
    metadata: { role: input.role, storeId: org.storeId, departmentId: org.departmentId, employeeNumber: input.employeeNumber },
  });

  // Le mot de passe temporaire n'est visible qu'ici, une seule fois.
  return { user: toDto(data as unknown as UserRow), temporaryPassword };
}

// ----------------------------------------------------------------------------
// Lecture
// ----------------------------------------------------------------------------
export async function listUsers(auth: AuthContext, q: ListUsersQuery) {
  let query = supabaseAdmin.from('users').select(HR_COLS, { count: 'exact' }).eq('company_id', auth.companyId!);

  // ── Périmètre manager : filtrage automatique ──
  // Manager de rayon → ne voit que les employés de son rayon
  // Manager de magasin (sans rayon) → voit tous les employés de son magasin
  if (auth.role === 'store_manager') {
    if (auth.departmentId) {
      query = query.eq('department_id', auth.departmentId);
    } else if (auth.storeId) {
      query = query.eq('store_id', auth.storeId);
    } else {
      // Manager sans affectation → ne voit que lui-même
      query = query.eq('id', auth.userId);
    }
  }

  // ── Filtres utilisateur (query params) ──
  if (q.status) query = query.eq('status', q.status);
  if (q.role) query = query.eq('role', q.role);
  if (q.storeId) query = query.eq('store_id', q.storeId);
  if (q.departmentId) query = query.eq('department_id', q.departmentId);
  if (q.q) query = query.or(`first_name.ilike.*${q.q}*,last_name.ilike.*${q.q}*,employee_number.ilike.*${q.q}*`);

  const from = (q.page - 1) * q.limit;
  const { data, count, error } = await query
    .order('last_name').order('first_name').order('id')
    .range(from, from + q.limit - 1);
  if (error) throw mapWriteError(error);

  return { items: (data as unknown as UserRow[]).map(toDto), page: q.page, limit: q.limit, total: count ?? 0 };
}

export async function getUser(auth: AuthContext, id: string) {
  return toDto(await getUserRow(auth.companyId!, id));
}

/**
 * Annuaire : miroir de la RLS users_select, avec colonnes minimales.
 *  - Admin RH : toute l'entreprise · Manager : son magasin · Employé : son équipe (rayon)
 * Le téléphone n'est volontairement PAS exposé (données personnelles).
 */
export async function getDirectory(auth: AuthContext, q: DirectoryQuery) {
  let query = supabaseAdmin
    .from('users')
    .select('id, employee_number, first_name, last_name, job_title, avatar_path, role, department_id', { count: 'exact' })
    .eq('company_id', auth.companyId!)
    .eq('status', 'active');

  if (auth.role === 'store_manager') {
    if (auth.storeId) {
      query = query.eq('store_id', auth.storeId);
      if (auth.departmentId) query = query.eq('department_id', auth.departmentId);
    } else query = query.eq('id', auth.userId);
  } else if (auth.role === 'employee') {
    query = auth.departmentId ? query.eq('department_id', auth.departmentId) : query.eq('id', auth.userId);
  }
  if (q.q) query = query.or(`first_name.ilike.*${q.q}*,last_name.ilike.*${q.q}*`);

  const from = (q.page - 1) * q.limit;
  const { data, count, error } = await query
    .order('last_name').order('first_name').order('id')
    .range(from, from + q.limit - 1);
  if (error) throw mapWriteError(error);

  const rows = (data ?? []) as unknown as Array<{
    id: string; employee_number: string; first_name: string; last_name: string; job_title: string | null;
    avatar_path: string | null; role: UserRole; department_id: string | null;
  }>;
  return {
    items: rows.map((u) => ({
      id: u.id, employeeNumber: u.employee_number, firstName: u.first_name, lastName: u.last_name, jobTitle: u.job_title,
      avatarPath: u.avatar_path, role: u.role, departmentId: u.department_id,
    })),
    page: q.page, limit: q.limit, total: count ?? 0,
  };
}

// ----------------------------------------------------------------------------
// Modification
// ----------------------------------------------------------------------------
export async function updateUser(auth: AuthContext, id: string, input: UpdateUserInput) {
  const companyId = auth.companyId!;
  const target = await getUserRow(companyId, id);

  if (id === auth.userId && input.role && input.role !== target.role) {
    throw new AppError(403, 'CANNOT_CHANGE_OWN_ROLE', 'Vous ne pouvez pas modifier votre propre rôle.');
  }

  // Rattachement : si le magasin change sans nouveau rayon, l'ancien rayon est retiré
  let org = { storeId: target.store_id, departmentId: target.department_id };
  if (input.storeId !== undefined || input.departmentId !== undefined) {
    const nextStore = input.storeId !== undefined ? input.storeId : target.store_id;
    let nextDept = input.departmentId !== undefined ? input.departmentId : target.department_id;
    if (nextStore !== target.store_id && input.departmentId === undefined) nextDept = null;
    org = await resolveOrg(companyId, { storeId: nextStore, departmentId: nextDept });
  }

  const nextRole = input.role ?? target.role;
  // Admin RH = périmètre entreprise : élimine aussi les anciennes affectations incohérentes.
  if (nextRole === 'hr_admin') org = { storeId: null, departmentId: null };
  if (nextRole === 'store_manager' && !org.storeId) {
    throw new AppError(400, 'STORE_REQUIRED', 'Un manager doit être rattaché à un magasin.');
  }
  if (target.role === 'hr_admin' && nextRole !== 'hr_admin' && target.status === 'active') {
    await assertNotLastHrAdmin(companyId, id);
  }

  const patch: Record<string, unknown> = {};
  if (input.firstName !== undefined) patch.first_name = input.firstName;
  if (input.lastName !== undefined) patch.last_name = input.lastName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.jobTitle !== undefined) patch.job_title = input.jobTitle;
  if (input.role !== undefined) patch.role = input.role; // le rôle est relu en base à chaque requête : effet immédiat
  patch.store_id = org.storeId;
  patch.department_id = org.departmentId;

  const { data, error } = await supabaseAdmin
    .from('users').update(patch).eq('id', id).eq('company_id', companyId).select(HR_COLS).single();
  if (error || !data) throw mapWriteError(error ?? {});

  const changes: Record<string, unknown> = {};
  if (input.role !== undefined && input.role !== target.role) changes.role = { from: target.role, to: input.role };
  if (org.storeId !== target.store_id) changes.storeId = { from: target.store_id, to: org.storeId };
  if (org.departmentId !== target.department_id) changes.departmentId = { from: target.department_id, to: org.departmentId };
  // Données personnelles : on journalise QUE le nom des champs modifiés, jamais leur valeur
  const personal = (['firstName', 'lastName', 'phone', 'jobTitle'] as const).filter((k) => input[k] !== undefined);
  if (personal.length > 0) changes.personalFields = personal;
  if (Object.keys(changes).length > 0) {
    await audit({ companyId, actor: auth, action: 'user.updated', targetType: 'user', targetId: id, metadata: { changes } });
    // Rôle ou rattachement modifié : reconnexion forcée pour que l'appareil rejoigne les bonnes salles
    if (changes.role || changes.storeId || changes.departmentId) kickUser(companyId, id, 'refresh');
  }
  return toDto(data as unknown as UserRow);
}

// ----------------------------------------------------------------------------
// Offboarding / suspension / réactivation
// ----------------------------------------------------------------------------
export async function changeStatus(auth: AuthContext, id: string, status: UserStatus) {
  const companyId = auth.companyId!;
  if (id === auth.userId) {
    throw new AppError(403, 'CANNOT_CHANGE_OWN_STATUS', 'Vous ne pouvez pas modifier votre propre statut.');
  }
  const target = await getUserRow(companyId, id);
  if (target.status === status) return { user: toDto(target) }; // idempotent

  if (status !== 'active' && target.role === 'hr_admin' && target.status === 'active') {
    await assertNotLastHrAdmin(companyId, id);
  }

  const patch: Record<string, unknown> = { status };
  let temporaryPassword: string | undefined;

  // Retour d'un ancien employé : l'ancien mot de passe n'est plus valable, on en réémet un temporaire
  if (status === 'active' && target.status === 'offboarded') {
    temporaryPassword = generateTempPassword();
    patch.password_hash = await hashPassword(temporaryPassword);
    patch.must_change_password = true;
    patch.failed_login_attempts = 0;
    patch.locked_until = null;
  }

  // Le trigger SQL incrémente token_version => tous les JWT de cet employé sont refusés immédiatement
  const { data, error } = await supabaseAdmin
    .from('users').update(patch).eq('id', id).eq('company_id', companyId).select(HR_COLS).single();
  if (error || !data) throw mapWriteError(error ?? {});

  await audit({
    companyId, actor: auth, action: 'user.status_changed', targetType: 'user', targetId: id,
    metadata: { from: target.status, to: status, passwordReissued: !!temporaryPassword },
  });

  // Plus de notifications push vers les appareils d'un employé parti ou suspendu
  if (status !== 'active') {
    await supabaseAdmin.from('devices').delete().eq('user_id', id).eq('company_id', companyId);
    kickUser(companyId, id, 'disabled'); // coupe aussi la connexion temps réel, immédiatement
  }
  return { user: toDto(data as unknown as UserRow), ...(temporaryPassword && { temporaryPassword }) };
}

export async function resetPassword(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;
  if (id === auth.userId) {
    throw new AppError(403, 'USE_CHANGE_PASSWORD', 'Utilisez « changer mon mot de passe » pour votre propre compte.');
  }
  const target = await getUserRow(companyId, id);
  if (target.status !== 'active') {
    throw new AppError(409, 'USER_NOT_ACTIVE', "Ce compte n'est pas actif.");
  }

  const temporaryPassword = generateTempPassword();
  // Changer password_hash déclenche aussi la révocation des sessions existantes (trigger)
  const { error } = await supabaseAdmin
    .from('users')
    .update({
      password_hash: await hashPassword(temporaryPassword),
      must_change_password: true,
      failed_login_attempts: 0,
      locked_until: null,
    })
    .eq('id', id).eq('company_id', companyId);
  if (error) throw mapWriteError(error);
  await audit({ companyId, actor: auth, action: 'user.password_reset', targetType: 'user', targetId: id });
  kickUser(companyId, id, 'password_reset');
  return { temporaryPassword };
}

/** Déverrouillage manuel après les 5 échecs de connexion. */
export async function unlockUser(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;
  await getUserRow(companyId, id);
  const { data, error } = await supabaseAdmin
    .from('users')
    .update({ failed_login_attempts: 0, locked_until: null })
    .eq('id', id).eq('company_id', companyId).select(HR_COLS).single();
  if (error || !data) throw mapWriteError(error ?? {});
  await audit({ companyId, actor: auth, action: 'user.unlocked', targetType: 'user', targetId: id });
  return toDto(data as unknown as UserRow);
}
