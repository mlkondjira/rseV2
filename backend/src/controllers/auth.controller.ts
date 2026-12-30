import { asyncHandler } from '../utils/asyncHandler';
import * as authService from '../services/auth.service';
import { changePasswordSchema, loginSchema } from '../validators/auth.validator';

export const login = asyncHandler(async (req, res) => {
  res.json(await authService.login(loginSchema.parse(req.body)));
});

export const changePassword = asyncHandler(async (req, res) => {
  res.json(await authService.changePassword(req.auth!.userId, changePasswordSchema.parse(req.body)));
});
