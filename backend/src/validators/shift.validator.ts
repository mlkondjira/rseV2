import { z } from 'zod';

const uuid = z.string().uuid();
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createShiftSchema = z
  .object({
    userId: uuid,
    storeId: uuid.optional(),
    departmentId: uuid.nullish(),
    date: z.string().regex(dateRegex, 'Format de date invalide (AAAA-MM-JJ)'),
    startTime: z.string().regex(timeRegex, 'Format heure de début invalide (HH:MM)'),
    endTime: z.string().regex(timeRegex, 'Format heure de fin invalide (HH:MM)'),
    breakMinutes: z.number().int().min(0).max(480).default(0),
    roleLabel: z.string().trim().max(100).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const updateShiftSchema = z
  .object({
    userId: uuid.optional(),
    departmentId: uuid.nullish(),
    date: z.string().regex(dateRegex).optional(),
    startTime: z.string().regex(timeRegex).optional(),
    endTime: z.string().regex(timeRegex).optional(),
    breakMinutes: z.number().int().min(0).max(480).optional(),
    roleLabel: z.string().trim().max(100).nullish(),
    notes: z.string().trim().max(1000).nullish(),
    isModified: z.boolean().optional(),
  })
  .strict();

export const listShiftsQuerySchema = z.object({
  storeId: uuid.optional(),
  departmentId: uuid.optional(),
  userId: uuid.optional(),
  startDate: z.string().regex(dateRegex).optional(),
  endDate: z.string().regex(dateRegex).optional(),
});

export const createShiftSwapSchema = z
  .object({
    requesterShiftId: uuid,
    targetUserId: uuid.nullish(), // optionnel si offre ouverte à l'équipe
    targetShiftId: uuid.nullish(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const peerResponseSwapSchema = z
  .object({
    accept: z.boolean(),
    counterShiftId: uuid.optional(), // le shift que le collègue propose en échange
  })
  .strict();

export const managerDecideSwapSchema = z
  .object({
    status: z.enum(['approved', 'rejected']),
    managerComment: z.string().trim().max(500).optional(),
  })
  .strict();

export const listShiftSwapsQuerySchema = z.object({
  status: z.enum(['pending_peer', 'pending_manager', 'approved', 'rejected', 'cancelled']).optional(),
  storeId: uuid.optional(),
  departmentId: uuid.optional(),
  scope: z.enum(['mine', 'open', 'managed']).default('mine'),
});

export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;
export type ListShiftsQuery = z.infer<typeof listShiftsQuerySchema>;
export type CreateShiftSwapInput = z.infer<typeof createShiftSwapSchema>;
export type PeerResponseSwapInput = z.infer<typeof peerResponseSwapSchema>;
export type ManagerDecideSwapInput = z.infer<typeof managerDecideSwapSchema>;
export type ListShiftSwapsQuery = z.infer<typeof listShiftSwapsQuerySchema>;
