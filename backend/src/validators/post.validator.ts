import { z } from 'zod';

import { createPollSchema } from './poll.validator';

const uuid = z.string().uuid();
const MIME_BY_TYPE = { image: /^image\//, video: /^video\//, pdf: /^application\/pdf$/ } as const;

const mediaSchema = z
  .object({
    type: z.enum(['image', 'video', 'pdf']),
    // Fichier déjà envoyé dans Supabase Storage (URL signée d'upload) : on ne reçoit que le chemin
    storagePath: z.string().min(3).max(300).regex(/^[A-Za-z0-9._\/-]+$/).refine((p) => !p.includes('..')),
    mimeType: z.string().max(100),
    sizeBytes: z.number().int().positive().max(100 * 1024 * 1024),
    durationSec: z.number().int().positive().max(180).optional(), // vidéos courtes
  })
  .strict();

export const createPostSchema = z
  .object({
    scope: z.enum(['company', 'store', 'team']),
    storeId: uuid.nullish(),
    departmentId: uuid.nullish(),
    title: z.string().trim().max(150).optional(),
    body: z.string().trim().max(5000).default(''),
    isUrgent: z.boolean().default(false),
    isPinned: z.boolean().default(false),
    allowComments: z.boolean().default(true),
    requiresAcknowledgement: z.boolean().default(false),
    expiresAt: z.string().datetime().optional(),
    media: z.array(mediaSchema).max(10).default([]),
    poll: createPollSchema.optional(),
  })
  .strict() // rejette tout champ inconnu (ex: company_id, author_id)
  .superRefine((v, ctx) => {
    if (!v.title && !v.body && v.media.length === 0 && !v.poll) {
      ctx.addIssue({ code: 'custom', message: 'Une publication ne peut pas être vide.' });
    }
    if (v.scope === 'team' && !v.departmentId) {
      ctx.addIssue({ code: 'custom', path: ['departmentId'], message: 'departmentId requis pour le scope team.' });
    }
    if (v.scope === 'company' && (v.storeId || v.departmentId)) {
      ctx.addIssue({ code: 'custom', message: 'Le scope company ne prend ni magasin ni rayon.' });
    }
    v.media.forEach((m, i) => {
      if (!MIME_BY_TYPE[m.type].test(m.mimeType)) {
        ctx.addIssue({ code: 'custom', path: ['media', i, 'mimeType'], message: 'Type MIME incohérent.' });
      }
    });
  });

const feedSearchText = z.string().trim().regex(/^[\p{L}\p{N} .'-]{1,50}$/u);

export const feedQuerySchema = z.object({
  scope: z.enum(['company', 'store', 'team']).optional(), // onglets Général / Magasin / Rayon
  storeId: uuid.optional(),
  departmentId: uuid.optional(),
  q: feedSearchText.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const idParamSchema = z.object({ id: uuid });

export type CreatePostInput = z.infer<typeof createPostSchema>;
export type FeedQuery = z.infer<typeof feedQuerySchema>;
