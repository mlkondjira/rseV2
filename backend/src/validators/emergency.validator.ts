import { z } from 'zod';

const uuid = z.string().uuid();

export const emergencyCategorySchema = z.enum([
  'sst',
  'security',
  'management',
  'medical',
  'maintenance',
]);

export const createEmergencyContactSchema = z
  .object({
    storeId: uuid.nullish(),
    category: emergencyCategorySchema.default('sst'),
    title: z.string().trim().min(2).max(100),
    contactName: z.string().trim().max(100).optional(),
    phone: z.string().trim().min(2).max(30),
    userId: uuid.nullish(),
    isDuty: z.boolean().default(false),
    notes: z.string().trim().max(300).optional(),
    position: z.number().int().default(0),
  })
  .strict();

export const updateEmergencyContactSchema = z
  .object({
    storeId: uuid.nullish(),
    category: emergencyCategorySchema.optional(),
    title: z.string().trim().min(2).max(100).optional(),
    contactName: z.string().trim().max(100).nullish(),
    phone: z.string().trim().min(2).max(30).optional(),
    userId: uuid.nullish(),
    isDuty: z.boolean().optional(),
    notes: z.string().trim().max(300).nullish(),
    position: z.number().int().optional(),
  })
  .strict();

export const listEmergencyContactsQuerySchema = z.object({
  storeId: uuid.optional(),
  category: emergencyCategorySchema.optional(),
});

export type EmergencyCategory = z.infer<typeof emergencyCategorySchema>;
export type CreateEmergencyContactInput = z.infer<typeof createEmergencyContactSchema>;
export type UpdateEmergencyContactInput = z.infer<typeof updateEmergencyContactSchema>;
export type ListEmergencyContactsQuery = z.infer<typeof listEmergencyContactsQuerySchema>;
