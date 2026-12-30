import { z } from 'zod';

export const auditQuerySchema = z.object({
  // "user.status_changed" (exact) ou "user." (tous les événements utilisateur)
  action: z.string().regex(/^[a-z_]+(\.[a-z_]*)?$/).max(60).optional(),
  actorId: z.string().uuid().optional(),
  targetId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(['json', 'csv']).default('json'),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;
