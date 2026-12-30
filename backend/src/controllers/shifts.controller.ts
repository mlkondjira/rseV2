import { asyncHandler } from '../utils/asyncHandler';
import * as shiftsService from '../services/shifts.service';
import { importShiftCsv } from '../services/shiftImport.service';
import { AppError } from '../utils/errors';
import {
  createShiftSchema,
  createShiftSwapSchema,
  listShiftsQuerySchema,
  listShiftSwapsQuerySchema,
  managerDecideSwapSchema,
  peerResponseSwapSchema,
  updateShiftSchema,
} from '../validators/shift.validator';
import { idParamSchema } from '../validators/post.validator';

export const listShifts = asyncHandler(async (req, res) => {
  res.json(await shiftsService.listShifts(req.auth!, listShiftsQuerySchema.parse(req.query)));
});

export const createShift = asyncHandler(async (req, res) => {
  res.status(201).json(await shiftsService.createShift(req.auth!, createShiftSchema.parse(req.body)));
});

export const importShifts = asyncHandler(async (req, res) => {
  if (typeof req.body !== 'string' || !req.body.trim()) throw new AppError(400, 'INVALID_CSV', 'Corps CSV requis.');
  const dryRun = req.query.dryRun === 'true';
  const result = await importShiftCsv(req.auth!, req.body, dryRun);
  res.status(dryRun ? 200 : 201).json(result);
});

export const updateShift = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await shiftsService.updateShift(req.auth!, id, updateShiftSchema.parse(req.body)));
});

export const deleteShift = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await shiftsService.deleteShift(req.auth!, id));
});

export const acknowledgeShift = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await shiftsService.acknowledgeShift(req.auth!, id));
});

// Bourse d'échange
export const listSwaps = asyncHandler(async (req, res) => {
  res.json(await shiftsService.listShiftSwaps(req.auth!, listShiftSwapsQuerySchema.parse(req.query)));
});

export const createSwap = asyncHandler(async (req, res) => {
  res.status(201).json(await shiftsService.createSwapRequest(req.auth!, createShiftSwapSchema.parse(req.body)));
});

export const peerRespond = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await shiftsService.peerRespondSwap(req.auth!, id, peerResponseSwapSchema.parse(req.body)));
});

export const managerDecide = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await shiftsService.managerDecideSwap(req.auth!, id, managerDecideSwapSchema.parse(req.body)));
});
