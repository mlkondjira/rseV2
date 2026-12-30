import { asyncHandler } from '../utils/asyncHandler';
import * as devices from '../services/devices.service';
import { sendTestPush } from '../services/push.service';
import { registerDeviceSchema, unregisterDeviceSchema } from '../validators/devices.validator';

export const register = asyncHandler(async (req, res) => {
  await devices.registerDevice(req.auth!, registerDeviceSchema.parse(req.body));
  res.status(204).end();
});

export const unregister = asyncHandler(async (req, res) => {
  await devices.unregisterDevice(req.auth!, unregisterDeviceSchema.parse(req.body).fcmToken);
  res.status(204).end();
});

export const test = asyncHandler(async (req, res) => {
  res.json(await sendTestPush(req.auth!));
});
