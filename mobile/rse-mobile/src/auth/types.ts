export type UserRole = 'super_admin' | 'hr_admin' | 'store_manager' | 'employee';

export interface SessionUser {
  id: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  companyId: string | null;
  storeId: string | null;
  departmentId: string | null;
}

export interface Session {
  token: string;
  refreshToken?: string;
  user: SessionUser;
  mustChangePassword: boolean; // mot de passe temporaire : écran de changement obligatoire
}
