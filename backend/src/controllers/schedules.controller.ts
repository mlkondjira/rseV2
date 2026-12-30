import { asyncHandler } from '../utils/asyncHandler';
import * as svc from '../services/schedules.service';
import { idParamSchema } from '../validators/post.validator';
import { createScheduleSchema, listSchedulesQuerySchema, updateScheduleSchema } from '../validators/schedule.validator';

export const list = asyncHandler(async (req, res) => {
  res.json(await svc.listSchedules(req.auth!, listSchedulesQuerySchema.parse(req.query)));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await svc.createSchedule(req.auth!, createScheduleSchema.parse(req.body)));
});

export const update = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await svc.updateSchedule(req.auth!, id, updateScheduleSchema.parse(req.body)));
});

export const remove = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await svc.deleteSchedule(req.auth!, id);
  res.status(204).end();
});
