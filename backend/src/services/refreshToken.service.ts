import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { signAccessToken } from '../utils/jwt';
import { logger } from '../utils/logger';
import { getRequestContext } from '../utils/requestContext';
import type { UserRole } from '../types/roles';

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function generateRawToken(): string {
  return randomBytes(48).toString('base64url');
}

export async function issueRefreshToken(user: {
  id: string;
  company_id: string | null;
  token_version: number;
}): Promise<string | undefined> {
  if (!user.company_id) return undefined;

  const raw = generateRawToken();
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000).toISOString();
  const ctx = getRequestContext();

  const { error } = await supabaseAdmin.from('refresh_tokens').insert({
    company_id: user.company_id,
    user_id: user.id,
    token_hash: tokenHash,
    token_version: user.token_version,
    expires_at: expiresAt,
    ip: ctx?.ip ?? null,
    user_agent: ctx?.userAgent ?? null,
  });

  if (error) {
    logger.warn('refresh_tokens insert failed (migration 014 appliquée ?)', { reason: error.message });
    return undefined;
  }

  return raw;
}

export async function revokeAllUserRefreshTokens(userId: string): Promise<void> {
  await supabaseAdmin
    .from('refresh_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('revoked_at', null);
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await supabaseAdmin
    .from('refresh_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('token_hash', tokenHash)
    .is('revoked_at', null);
}

export async function rotateRefreshToken(rawToken: string) {
  const tokenHash = hashToken(rawToken);

  const { data: row, error } = await supabaseAdmin
    .from('refresh_tokens')
    .select('id, company_id, user_id, token_version, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (error || !row) {
    throw new AppError(401, 'AUTH_INVALID_REFRESH_TOKEN', 'Session expirée. Veuillez vous reconnecter.');
  }

  // Détection de réutilisation d'un refresh token déjà tourné => compromission probable : on révoque tout.
  if (row.revoked_at) {
    await revokeAllUserRefreshTokens(row.user_id);
    logger.warn('REFRESH_TOKEN_REUSED', { userId: row.user_id, companyId: row.company_id });
    throw new AppError(401, 'AUTH_REFRESH_TOKEN_REUSED', 'Session révoquée par sécurité. Veuillez vous reconnecter.');
  }

  if (new Date(row.expires_at) <= new Date()) {
    await revokeRefreshToken(rawToken);
    throw new AppError(401, 'AUTH_INVALID_REFRESH_TOKEN', 'Session expirée. Veuillez vous reconnecter.');
  }

  const { data: user } = await supabaseAdmin
    .from('users')
    .select('id, company_id, store_id, department_id, first_name, last_name, role, status, must_change_password, token_version')
    .eq('id', row.user_id)
    .eq('company_id', row.company_id)
    .maybeSingle();

  if (!user || user.status !== 'active' || user.token_version !== row.token_version) {
    await revokeAllUserRefreshTokens(row.user_id);
    throw new AppError(401, 'AUTH_SESSION_REVOKED', 'Session invalide ou révoquée.');
  }

  const { data: company } = await supabaseAdmin
    .from('companies')
    .select('status')
    .eq('id', row.company_id)
    .maybeSingle();

  if (!company || company.status !== 'active') {
    throw new AppError(403, 'COMPANY_SUSPENDED', "L'accès de votre entreprise est suspendu.");
  }

  // Rotation atomique : on génère le nouveau jeton et on marque l'ancien comme révoqué.
  const nextRaw = generateRawToken();
  const nextHash = hashToken(nextRaw);
  const nextExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000).toISOString();
  const ctx = getRequestContext();

  const { data: revoked } = await supabaseAdmin
    .from('refresh_tokens')
    .update({ revoked_at: new Date().toISOString(), replaced_by_hash: nextHash })
    .eq('id', row.id)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();

  if (!revoked) {
    await revokeAllUserRefreshTokens(row.user_id);
    throw new AppError(401, 'AUTH_REFRESH_TOKEN_REUSED', 'Session révoquée par sécurité. Veuillez vous reconnecter.');
  }

  const { error: insertError } = await supabaseAdmin.from('refresh_tokens').insert({
    company_id: user.company_id,
    user_id: user.id,
    token_hash: nextHash,
    token_version: user.token_version,
    expires_at: nextExpiresAt,
    ip: ctx?.ip ?? null,
    user_agent: ctx?.userAgent ?? null,
  });

  if (insertError) {
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }

  return {
    accessToken: signAccessToken({
      id: user.id,
      company_id: user.company_id,
      role: user.role as UserRole,
      token_version: user.token_version,
    }),
    refreshToken: nextRaw,
    mustChangePassword: user.must_change_password,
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
