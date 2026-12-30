import type { AuthContext, PostScope } from '../types/roles';

/**
 * Qui peut publier où ? (miroir applicatif de la policy RLS posts_insert)
 *  - hr_admin      : tous les scopes de son entreprise
 *  - store_manager : uniquement 'store' / 'team' de SON magasin
 *  - employee      : jamais
 * L'appartenance du rayon au magasin est aussi garantie par la FK composite en base.
 */
export function canPublish(
  auth: AuthContext,
  target: { scope: PostScope; storeId?: string | null; departmentId?: string | null },
): boolean {
  if (auth.role === 'hr_admin') return true;
  if (auth.role === 'store_manager') {
    if (!auth.storeId || target.storeId !== auth.storeId) return false;
    if (auth.departmentId) return target.scope === 'team' && target.departmentId === auth.departmentId;
    return target.scope !== 'company';
  }
  return false;
}
