import { asyncHandler } from '../utils/asyncHandler';
import * as emergencyService from '../services/emergency.service';
import {
  createEmergencyContactSchema,
  listEmergencyContactsQuerySchema,
  updateEmergencyContactSchema,
} from '../validators/emergency.validator';
import { idParamSchema } from '../validators/post.validator';

export const list = asyncHandler(async (req, res) => {
  res.json(await emergencyService.listContacts(req.auth!, listEmergencyContactsQuerySchema.parse(req.query)));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await emergencyService.createContact(req.auth!, createEmergencyContactSchema.parse(req.body)));
});

export const update = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await emergencyService.updateContact(req.auth!, id, updateEmergencyContactSchema.parse(req.body)));
});

export const remove = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await emergencyService.deleteContact(req.auth!, id));
});

