import { z } from 'zod';

export const reactionSchema = z.object({ type: z.enum(['like', 'love', 'clap', 'wow', 'sad']) }).strict();

export const createCommentSchema = z
  .object({ body: z.string().trim().min(1, 'Commentaire vide').max(2000, 'Commentaire trop long') })
  .strict();

export const listCommentsQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const commentIdParamSchema = z.object({ id: z.string().uuid() });
