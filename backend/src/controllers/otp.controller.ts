import { asyncHandler } from '../utils/asyncHandler';
import * as otp from '../services/otp.service';
import { otpRequestSchema, otpVerifySchema } from '../validators/otp.validator';

export const requestOtp = asyncHandler(async (req, res) => {
  res.status(202).json(await otp.requestOtp(otpRequestSchema.parse(req.body)));
});

export const verifyOtp = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await otp.verifyOtp(otpVerifySchema.parse(req.body)));
});
