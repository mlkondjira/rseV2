import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { asyncHandler } from '../utils/asyncHandler';
import { resolveAuth } from '../utils/resolveAuth';

/**
 * authenticate : vérifie le JWT puis relit l'utilisateur en base à chaque requête (voir resolveAuth).
 * C'est ce qui rend l'offboarding INSTANTANÉ : dès que status != 'active' ou que token_version change,
 * le token (même non expiré) est refusé.
 */
export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'AUTH_MISSING_TOKEN', 'Authentification requise.');
  }
  req.auth = await resolveAuth(header.slice(7));
  next();
});

/**
 * Bloque tout sauf le changement de mot de passe tant que l'employé utilise
 * son mot de passe temporaire (à placer APRÈS authenticate, sur toutes les routes sauf
 * POST /auth/change-password).
 */
export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction) {
  if (req.auth?.mustChangePassword) {
    return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Vous devez changer votre mot de passe temporaire.'));
  }
  next();
}
