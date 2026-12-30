import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import type { UserRole } from '../types/roles';

/** Autorise uniquement les rôles listés. Usage : router.post('/', requireRoles('hr_admin','store_manager'), ...) */
export const requireRoles =
  (...roles: UserRole[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(new AppError(403, 'FORBIDDEN', "Vous n'avez pas les droits nécessaires."));
    }
    next();
  };

/**
 * Impose un contexte entreprise. Les routes métier (feed, users...) l'exigent :
 * un super_admin (company_id = null) ne peut PAS lire les données d'un tenant par ce biais.
 */
export function requireTenant(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.companyId) {
    return next(new AppError(403, 'TENANT_REQUIRED', 'Cette route nécessite un contexte entreprise.'));
  }
  next();
}

/**
 * Règle d'or multi-tenant : le company_id ne vient JAMAIS du client.
 * On rejette toute tentative de l'injecter via body / query / params.
 */
const FORBIDDEN_KEYS = ['company_id', 'companyId', 'tenant_id', 'tenantId'];
export function forbidClientTenantId(req: Request, _res: Response, next: NextFunction) {
  for (const source of [req.body, req.query, req.params]) {
    if (source && typeof source === 'object' && FORBIDDEN_KEYS.some((k) => k in source)) {
      return next(new AppError(400, 'TENANT_ID_NOT_ALLOWED', 'Paramètre non autorisé.'));
    }
  }
  next();
}
