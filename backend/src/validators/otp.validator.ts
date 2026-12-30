import { z } from 'zod';

const companyCode = z.string().trim().regex(/^[A-Za-z0-9_-]{3,20}$/);
const phone = z.string().regex(/^\+[1-9][0-9]{7,14}$/, 'Format international requis, ex: +221771234567');

export const otpRequestSchema = z
  .object({ companyCode, phone, channel: z.enum(['whatsapp', 'sms']).optional() })
  .strict();

export const otpVerifySchema = z
  .object({ companyCode, phone, code: z.string().regex(/^[0-9]{6}$/) })
  .strict();

export type OtpRequestInput = z.infer<typeof otpRequestSchema>;
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
