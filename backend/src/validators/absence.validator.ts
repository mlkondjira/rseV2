import { z } from 'zod';

export const absenceTypeSchema = z.enum([
  'late',
  'illness',
  'family_emergency',
  'transport',
  'other',
]);

export const absenceStatusSchema = z.enum([
  'pending',
  'acknowledged',
  'justified',
  'rejected',
]);

export const createAbsenceSchema = z.object({
  type: absenceTypeSchema,
  startDate: z.string().datetime().optional(), // default now
  endDate: z.string().datetime().optional().nullable(),
  estimatedDelayMinutes: z.number().int().min(1).max(1440).optional().nullable(),
  reason: z.string().max(1000).optional().nullable(),
});

export const updateAbsenceStatusSchema = z.object({
  status: z.enum(['acknowledged', 'justified', 'rejected']),
  managerNote: z.string().max(1000).optional().nullable(),
});

export const listAbsencesQuerySchema = z.object({
  status: absenceStatusSchema.optional(),
  type: absenceTypeSchema.optional(),
  storeId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export type AbsenceType = z.infer<typeof absenceTypeSchema>;
export type AbsenceStatus = z.infer<typeof absenceStatusSchema>;
export type CreateAbsenceInput = z.infer<typeof createAbsenceSchema>;
export type UpdateAbsenceStatusInput = z.infer<typeof updateAbsenceStatusSchema>;
export type ListAbsencesQuery = z.infer<typeof listAbsencesQuerySchema>;
