import argon2 from 'argon2';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { signAccessToken } from '../utils/jwt';
import { ARGON_OPTS } from '../utils/password';
import { logger } from '../utils/logger';
import { audit } from './audit.service';
import { issueRefreshToken, revokeAllUserRefreshTokens } from './refreshToken.service';
import type { ChangePasswordInput, LoginInput } from '../validators/auth.validator';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

// Hash factice : on vérifie TOUJOURS un hash, même si le compte n'existe pas
// => temps de réponse identique, pas d'énumération de matricules.
const DUMMY_HASH = argon2.hash('dummy-password-for-timing', ARGON_OPTS);

const invalidCredentials = () =>
  new AppError(401, 'AUTH_INVALID_CREDENTIALS', 'Code entreprise, matricule ou mot de passe incorrect.');

export async function login(input: LoginInput) {
  // 1. Résolution du tenant par code entreprise (citext : insensible à la casse)
  const { data: company } = await supabaseAdmin
    .from('companies')
    .select('id, status')
    .eq('code', input.companyCode)
    .maybeSingle();

  // 2. Le matricule n'est unique QU'AU SEIN d'une entreprise : on filtre toujours par company_id
  const { data: user } = company
    ? await supabaseAdmin
        .from('users')
        .select(
          'id, company_id, store_id, department_id, first_name, last_name, role, status, password_hash, must_change_password, token_version, failed_login_attempts, locked_until',
        )
        .eq('company_id', company.id)
        .eq('employee_number', input.employeeNumber)
        .maybeSingle()
    : { data: null };

  if (!company || !user) {
    await argon2.verify(await DUMMY_HASH, input.password).catch(() => false);
    throw invalidCredentials();
  }

  // 3. Verrouillage temporaire anti brute-force (par compte)
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(429, 'AUTH_LOCKED', 'Trop de tentatives. Réessayez dans quelques minutes ou contactez les RH.');
  }

  // 4. Vérification du mot de passe AVANT de révéler le statut du compte
  const ok = await argon2.verify(user.password_hash, input.password).catch(() => false);
  if (!ok) {
    // Incrément atomique en base (verrou de ligne) pour empêcher le contournement par requêtes parallèles.
    let attempts = user.failed_login_attempts + 1;
    let lock = attempts >= MAX_FAILED_ATTEMPTS;
    const { data: rpcRows, error: rpcError } = await supabaseAdmin.rpc('record_failed_login', {
      p_user_id: user.id,
      p_max_attempts: MAX_FAILED_ATTEMPTS,
      p_lock_minutes: LOCK_MINUTES,
    });
    if (!rpcError && Array.isArray(rpcRows) && rpcRows[0]) {
      attempts = Number(rpcRows[0].failed_attempts ?? attempts);
      lock = Boolean(rpcRows[0].is_locked);
    } else if (rpcError) {
      // Fallback sécurisé si la migration 013 n'est pas encore appliquée sur l'environnement.
      logger.warn('record_failed_login RPC indisponible, repli non atomique', { reason: rpcError.message });
      await supabaseAdmin
        .from('users')
        .update({
          failed_login_attempts: lock ? 0 : attempts,
          locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
        })
        .eq('id', user.id);
    }
    // Journal : seulement quand le compte existe (les matricules inconnus sont couverts par le rate limiting)
    await audit({ companyId: company.id, actor: null, action: 'auth.login_failed', targetType: 'user', targetId: user.id, metadata: { failedAttempts: attempts } });
    if (lock) {
      await audit({ companyId: company.id, actor: null, action: 'auth.account_locked', targetType: 'user', targetId: user.id, metadata: { lockMinutes: LOCK_MINUTES } });
    }
    throw invalidCredentials();
  }

  // 5. Identifiants valides : on peut maintenant indiquer l'état du compte
  if (user.status !== 'active') {
    // Mot de passe correct mais compte désactivé : tentative d'un ancien employé, à tracer
    await audit({ companyId: company.id, actor: null, action: 'auth.login_denied', targetType: 'user', targetId: user.id, metadata: { reason: user.status } });
    throw new AppError(401, 'AUTH_ACCOUNT_DISABLED', "Ce compte n'est plus actif.");
  }
  if (company.status !== 'active') {
    await audit({ companyId: company.id, actor: null, action: 'auth.login_denied', targetType: 'user', targetId: user.id, metadata: { reason: 'company_suspended' } });
    throw new AppError(403, 'COMPANY_SUSPENDED', "L'accès de votre entreprise est suspendu.");
  }

  await supabaseAdmin
    .from('users')
    .update({ failed_login_attempts: 0, locked_until: null, last_login_at: new Date().toISOString() })
    .eq('id', user.id);

  const refreshToken = await issueRefreshToken(user);

  return {
    accessToken: signAccessToken(user),
    ...(refreshToken ? { refreshToken } : {}),
    mustChangePassword: user.must_change_password, // l'app redirige vers l'écran "nouveau mot de passe"
    user: {
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      role: user.role,
      companyId: user.company_id,
      storeId: user.store_id,
      departmentId: user.department_id,
    },
  };
}

export async function changePassword(userId: string, input: ChangePasswordInput) {
  const { data: user } = await supabaseAdmin
    .from('users')
    .select('id, password_hash, employee_number')
    .eq('id', userId)
    .single();
  if (!user) throw new AppError(401, 'AUTH_INVALID_TOKEN', 'Session invalide.');

  const ok = await argon2.verify(user.password_hash, input.currentPassword).catch(() => false);
  // 400 et non 401 : l'app ne doit pas déconnecter l'utilisateur pour une simple faute de frappe
  if (!ok) throw new AppError(400, 'CURRENT_PASSWORD_INCORRECT', 'Mot de passe actuel incorrect.');
  if (input.newPassword === input.currentPassword || input.newPassword === user.employee_number) {
    throw new AppError(400, 'PASSWORD_TOO_WEAK', 'Choisissez un mot de passe différent et non devinable.');
  }

  const { data: updated, error } = await supabaseAdmin
    .from('users')
    .update({ password_hash: await argon2.hash(input.newPassword, ARGON_OPTS), must_change_password: false })
    .eq('id', userId)
    .select('id, company_id, role, token_version')
    .single();
  if (error || !updated) throw new AppError(500, 'INTERNAL', 'Erreur interne.');

  // Le trigger SQL a incrémenté token_version : toutes les anciennes sessions sont révoquées.
  // On révoque aussi tous les refresh tokens existants et on renvoie une nouvelle paire.
  await revokeAllUserRefreshTokens(updated.id);
  const refreshToken = await issueRefreshToken(updated);
  await audit({ companyId: updated.company_id, actor: { userId: updated.id, role: updated.role }, action: 'auth.password_changed', targetType: 'user', targetId: updated.id });
  return { accessToken: signAccessToken(updated), ...(refreshToken ? { refreshToken } : {}) };
}
