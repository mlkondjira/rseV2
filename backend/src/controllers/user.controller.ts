import type { Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as userService from '../services/user.service';
import {
  createUserSchema, directoryQuerySchema, listUsersQuerySchema, statusSchema, updateUserSchema, userIdParamSchema,
} from '../validators/user.validator';

// Les réponses contenant un mot de passe temporaire ne doivent jamais être mises en cache
const noStore = (res: Response) => res.set('Cache-Control', 'no-store');

export const directory = asyncHandler(async (req, res) => {
  res.json(await userService.getDirectory(req.auth!, directoryQuerySchema.parse(req.query)));
});

export const list = asyncHandler(async (req, res) => {
  res.json(await userService.listUsers(req.auth!, listUsersQuerySchema.parse(req.query)));
});

export const getOne = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  res.json(await userService.getUser(req.auth!, id));
});

export const create = asyncHandler(async (req, res) => {
  const result = await userService.createUser(req.auth!, createUserSchema.parse(req.body));
  noStore(res).status(201).json(result);
});

export const update = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  res.json(await userService.updateUser(req.auth!, id, updateUserSchema.parse(req.body)));
});

export const setStatus = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { status } = statusSchema.parse(req.body);
  noStore(res).json(await userService.changeStatus(req.auth!, id, status));
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  noStore(res).json(await userService.resetPassword(req.auth!, id));
});

export const unlock = asyncHandler(async (req, res) => {
  const { id } = userIdParamSchema.parse(req.params);
  res.json(await userService.unlockUser(req.auth!, id));
});
