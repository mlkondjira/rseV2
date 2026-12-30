import { z } from 'zod';

export const createPollSchema = z.object({
  question: z.string().trim().min(3).max(250),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(6),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const votePollSchema = z.object({
  optionId: z.string().uuid(),
});

export type CreatePollInput = z.infer<typeof createPollSchema>;
export type VotePollInput = z.infer<typeof votePollSchema>;
