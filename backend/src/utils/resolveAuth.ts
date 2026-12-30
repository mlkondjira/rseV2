import { supabaseAdmin } from '../lib/supabase';
import { AppError } from './errors';
import { verifyAccessToken } from './jwt';
import type { AuthContext, UserRole } from '../types/roles';

interface UserRow {
  id: string;
  company_id: string | null;
  role: UserRole;
  store_id: string | null;
  department_id: string | null;
  status: 'active' | 'suspended' | 'offboarded';
  token_version: number;
  must_change_password: boolean;
  companies: { status: 'active' | 'suspended' } | null;
}

/**
 * Vérifie un JWT PUIS relit l'utilisateur en base. Utilisée par le middleware REST ET par la connexion WebSocket :
 * une seule source de vérité => les mêmes règles d'offboarding, de révocation et de suspension partout.
 * Rôle, magasin et rayon proviennent de la base, jamais du token (évite les privilèges périmés).
 */
export async function resolveAuth(token: string): Promise<AuthContext> {
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    // Expiré, signature invalide, mauvais algorithme/issuer/audience...
    throw new AppError(401, 'AUTH_INVALID_TOKEN', 'Session invalide ou expirée.');
  }

  const { data, error } = await supabaseAdmin
    .from('users')
    .select('id, company_id, role, store_id, department_id, status, token_version, must_change_password, companies(status)')
    .eq('id', claims.sub)
    .maybeSingle();

  if (error) throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  const user = data as unknown as UserRow | null;
  if (!user) throw new AppError(401, 'AUTH_INVALID_TOKEN', 'Session invalide.');

  // Offboarding / suspension : l'app mobile doit déconnecter l'utilisateur sur ce code.
  if (user.status !== 'active') throw new AppError(401, 'AUTH_ACCOUNT_DISABLED', "Ce compte n'est plus actif.");
  // Révocation globale (changement de mot de passe, offboarding puis réactivation...).
  if (user.token_version !== claims.tv) throw new AppError(401, 'AUTH_TOKEN_REVOKED', 'Session révoquée. Veuillez vous reconnecter.');
  // Cohérence tenant : le company_id du token doit correspondre à la base.
  if ((claims.cid ?? null) !== user.company_id) throw new AppError(401, 'AUTH_INVALID_TOKEN', 'Session invalide.');
  // Entreprise suspendue (impayé, résiliation) => tous ses utilisateurs sont bloqués.
  if (user.role !== 'super_admin' && user.companies?.status !== 'active') {
    throw new AppError(403, 'COMPANY_SUSPENDED', "L'accès de votre entreprise est suspendu.");
  }

  return {
    userId: user.id,
    companyId: user.company_id,
    role: user.role,
    storeId: user.store_id,
    departmentId: user.department_id,
    mustChangePassword: user.must_change_password,
  };
}
