export type UserRole = 'super_admin' | 'hr_admin' | 'store_manager' | 'employee';
export type PostScope = 'company' | 'store' | 'team';

/** Contexte d'identité attaché à chaque requête authentifiée. Source de vérité = la base, pas le JWT. */
export interface AuthContext {
  userId: string;
  companyId: string | null; // null uniquement pour super_admin
  role: UserRole;
  storeId: string | null;
  departmentId: string | null;
  mustChangePassword: boolean;
}
