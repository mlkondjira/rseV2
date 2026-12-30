import { z } from 'zod';

const uuid = z.string().uuid();
const phone = z.string().regex(/^\+[1-9][0-9]{7,14}$/, 'Format international requis, ex: +221771234567');
// super_admin n'est JAMAIS attribuable par un admin RH
const assignableRole = z.enum(['hr_admin', 'store_manager', 'employee']);

export const userIdParamSchema = z.object({ id: uuid });

export const createUserSchema = z
  .object({
    employeeNumber: z.string().trim().regex(/^[A-Za-z0-9._\/-]{1,50}$/),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: phone.optional(),
    jobTitle: z.string().trim().max(100).optional(),
    role: assignableRole.default('employee'),
    storeId: uuid.nullish(),
    departmentId: uuid.nullish(),
  })
  .strict()
  .superRefine((user, ctx) => {
    if (user.role === 'hr_admin' && (user.storeId || user.departmentId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['storeId'],
        message: 'Un Admin RH gère toute l’entreprise et ne peut pas être affecté à un magasin ou à un rayon.',
      });
    }
  });

export const updateUserSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: phone.nullable(), // null = effacer
    jobTitle: z.string().trim().max(100).nullable(),
    role: assignableRole,
    storeId: uuid.nullable(),
    departmentId: uuid.nullable(),
  })
  .partial()
  .strict() // le matricule n'est pas modifiable ; company_id / status / password_hash non plus
  .superRefine((user, ctx) => {
    if (user.role === 'hr_admin' && (user.storeId || user.departmentId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['storeId'],
        message: 'Un Admin RH gère toute l’entreprise et ne peut pas être affecté à un magasin ou à un rayon.',
      });
    }
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Aucun champ à modifier.' });

export const statusSchema = z.object({ status: z.enum(['active', 'suspended', 'offboarded']) }).strict();

// Recherche : caractères restreints car la valeur est injectée dans un filtre PostgREST (.or)
const searchText = z.string().trim().regex(/^[\p{L}\p{N} .'-]{1,50}$/u);

export const listUsersQuerySchema = z.object({
  q: searchText.optional(),
  status: z.enum(['active', 'suspended', 'offboarded']).optional(),
  role: assignableRole.optional(),
  storeId: uuid.optional(),
  departmentId: uuid.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const directoryQuerySchema = z.object({
  q: searchText.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;
export type UserStatus = 'active' | 'suspended' | 'offboarded';

// --- Import CSV -------------------------------------------------------------
// Le rôle et le rattachement (magasin / rayon) sont résolus dans le service ; ici : les champs "texte".
export const importRowSchema = z.object({
  employeeNumber: z.string().trim().regex(/^[A-Za-z0-9._\/-]{1,50}$/, 'Matricule invalide (lettres, chiffres, . _ - /)'),
  firstName: z.string().trim().min(1, 'Prénom requis').max(80, 'Prénom trop long'),
  lastName: z.string().trim().min(1, 'Nom requis').max(80, 'Nom trop long'),
  phone: phone.optional(),
  jobTitle: z.string().trim().max(100, 'Poste trop long').optional(),
});

export const importQuerySchema = z.object({
  dryRun: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  format: z.enum(['json', 'csv']).default('json'),
  // Indicatif appliqué aux numéros locaux (sans +), ex: +221. Absent => numéros locaux rejetés.
  countryCode: z.string().regex(/^\+[1-9][0-9]{0,3}$/).optional(),
});

export type ImportQuery = z.infer<typeof importQuerySchema>;
