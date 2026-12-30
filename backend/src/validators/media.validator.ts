import { z } from 'zod';

const MB = 1024 * 1024;

// Source de vérité du type et de l'extension : le MIME (le client n'envoie ni "type" ni nom de fichier)
export const MIME_RULES = {
  'image/jpeg': { type: 'image', ext: 'jpg' },
  'image/png': { type: 'image', ext: 'png' },
  'image/webp': { type: 'image', ext: 'webp' },
  'video/mp4': { type: 'video', ext: 'mp4' },
  'video/quicktime': { type: 'video', ext: 'mov' }, // vidéos iPhone
  'application/pdf': { type: 'pdf', ext: 'pdf' },
} as const;

export const SIZE_LIMITS = { image: 10 * MB, video: 50 * MB, pdf: 15 * MB } as const;

export const uploadUrlSchema = z
  .object({
    mimeType: z.enum(Object.keys(MIME_RULES) as [keyof typeof MIME_RULES, ...Array<keyof typeof MIME_RULES>]),
    sizeBytes: z.number().int().positive(),
  })
  .strict();

export type UploadUrlInput = z.infer<typeof uploadUrlSchema>;
