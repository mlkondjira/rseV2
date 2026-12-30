import { asyncHandler } from '../utils/asyncHandler';
import * as authService from '../services/auth.service';
import * as refreshService from '../services/refreshToken.service';
import { changePasswordSchema, loginSchema, logoutSchema, refreshTokenSchema } from '../validators/auth.validator';

export const login = asyncHandler(async (req, res) => {
  res.json(await authService.login(loginSchema.parse(req.body)));
});

export const refresh = asyncHandler(async (req, res) => {
  const { refreshToken } = refreshTokenSchema.parse(req.body);
  res.json(await refreshService.rotateRefreshToken(refreshToken));
});

export const logout = asyncHandler(async (req, res) => {
  const { refreshToken } = logoutSchema.parse(req.body ?? {});
  if (refreshToken) await refreshService.revokeRefreshToken(refreshToken);
  res.json({ ok: true });
});

export const changePassword = asyncHandler(async (req, res) => {
  res.json(await authService.changePassword(req.auth!.userId, changePasswordSchema.parse(req.body)));
});
