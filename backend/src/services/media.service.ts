import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { MIME_RULES, SIZE_LIMITS, UploadUrlInput } from '../validators/media.validator';
import type { AuthContext } from '../types/roles';

const MEDIA_BUCKET = 'post-media';

/**
 * Upload direct téléphone -> Supabase Storage (les fichiers ne transitent pas par Node : pas de goulot,
 * pas de timeout sur les vidéos). L'API ne délivre qu'une URL signée à usage unique, pour un chemin qu'ELLE choisit :
 *   <company_id>/<uuid>.<ext>   -- le client ne contrôle ni le dossier (isolation tenant) ni le nom (pas d'injection).
 * Taille max et types MIME sont aussi imposés par le bucket lui-même (migration 002).
 */
export async function createUploadUrl(auth: AuthContext, input: UploadUrlInput) {
  const { type, ext } = MIME_RULES[input.mimeType];
  if (input.sizeBytes > SIZE_LIMITS[type]) {
    throw new AppError(400, 'FILE_TOO_LARGE', `Fichier trop lourd (maximum ${SIZE_LIMITS[type] / (1024 * 1024)} Mo pour ce type).`);
  }

  const storagePath = `${auth.companyId}/${randomUUID()}.${ext}`;
  const { data, error } = await supabaseAdmin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(storagePath);
  if (error || !data) {
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }
  return { type, storagePath, uploadUrl: data.signedUrl };
}
