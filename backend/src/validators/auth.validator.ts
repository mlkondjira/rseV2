import { z } from 'zod';

export const loginSchema = z
  .object({
    // Regex stricte : ces valeurs sont utilisées dans des filtres de requête
    companyCode: z.string().trim().regex(/^[A-Za-z0-9_-]{3,20}$/),
    employeeNumber: z.string().trim().regex(/^[A-Za-z0-9._\/-]{1,50}$/),
    password: z.string().min(1).max(128), // max : évite le DoS par hash de mots de passe géants
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8, 'Au moins 8 caractères.').max(128),
  })
  .strict();

export const refreshTokenSchema = z
  .object({
    refreshToken: z.string().min(20).max(512),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().min(20).max(512).optional(),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
