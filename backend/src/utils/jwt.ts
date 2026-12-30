import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import type { UserRole } from '../types/roles';

/**
 * ATTENTION : dans un JWT Supabase, la claim `role` désigne le rôle POSTGRES
 * ('authenticated'). Notre rôle métier est donc dans `app_role`.
 */
export interface AccessTokenClaims {
  sub: string;           // users.id  (lu par la RLS via app.current_user_id())
  role: 'authenticated'; // rôle Postgres
  aud: 'authenticated';
  cid: string | null;    // company_id (indicatif : recoupé avec la base)
  app_role: UserRole;    // indicatif : la base fait foi
  tv: number;            // token_version : si != users.token_version => token révoqué
}

export function signAccessToken(user: {
  id: string; company_id: string | null; role: UserRole; token_version: number;
}): string {
  const claims: Omit<AccessTokenClaims, 'aud'> = {
    sub: user.id,
    role: 'authenticated',
    cid: user.company_id,
    app_role: user.role,
    tv: user.token_version,
  };
  return jwt.sign(claims, env.JWT_SECRET, {
    algorithm: 'HS256',
    audience: 'authenticated',
    issuer: env.JWT_ISSUER,
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  // `algorithms` épinglé : bloque les attaques "alg: none" / confusion d'algorithme.
  return jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
    audience: 'authenticated',
    issuer: env.JWT_ISSUER,
  }) as AccessTokenClaims;
}
