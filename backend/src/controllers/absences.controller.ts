import { asyncHandler } from '../utils/asyncHandler';
import * as svc from '../services/absences.service';
import { idParamSchema } from '../validators/post.validator';
import {
  createAbsenceSchema,
  listAbsencesQuerySchema,
  updateAbsenceStatusSchema,
} from '../validators/absence.validator';

export const list = asyncHandler(async (req, res) => {
  res.json(await svc.listAbsences(req.auth!, listAbsencesQuerySchema.parse(req.query)));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await svc.createAbsence(req.auth!, createAbsenceSchema.parse(req.body)));
});

export const updateStatus = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await svc.updateAbsenceStatus(req.auth!, id, updateAbsenceStatusSchema.parse(req.body)));
});
