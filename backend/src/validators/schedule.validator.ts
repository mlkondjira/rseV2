import { z } from 'zod';
import { isMonday } from '../utils/week';

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), 'Date invalide');
const MB = 1024 * 1024;

// Fichier déjà envoyé dans le stockage (POST /media/upload-url) : on ne reçoit que son chemin
const fileSchema = z
  .object({
    storagePath: z.string().min(3).max(300).regex(/^[A-Za-z0-9._\/-]+$/).refine((p) => !p.includes('..')),
    mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
    sizeBytes: z.number().int().positive().max(15 * MB),
  })
  .strict();

export const createScheduleSchema = z
  .object({
    weekStart: date.refine(isMonday, 'La semaine doit commencer un lundi'),
    storeId: uuid.nullish(),
    departmentId: uuid.nullish(),   // absent = planning de tout le magasin
    title: z.string().trim().max(150).optional(),
    notes: z.string().trim().max(5000).optional(),
    file: fileSchema.optional(),
    publish: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.publish && !v.notes && !v.file) {
      ctx.addIssue({ code: 'custom', message: 'Ajoutez un fichier ou une note avant de publier.' });
    }
  });

export const updateScheduleSchema = z
  .object({
    title: z.string().trim().max(150).nullable(),
    notes: z.string().trim().max(5000).nullable(),
    file: fileSchema.nullable(),     // null = retirer le fichier
    status: z.enum(['draft', 'published']),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Aucun champ à modifier.' });

export const listSchedulesQuerySchema = z.object({
  week: date.optional(),            // n'importe quel jour de la semaine : ramené au lundi
  storeId: uuid.optional(),         // filtres réservés aux RH / managers
  departmentId: uuid.optional(),
});

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export type ListSchedulesQuery = z.infer<typeof listSchedulesQuerySchema>;
