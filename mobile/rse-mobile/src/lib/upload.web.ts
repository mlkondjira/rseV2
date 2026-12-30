import { ApiError } from '../api/client';
import { requestUploadUrl, UploadUrl } from '../api/media';

/**
 * Version Web : envoi direct du fichier vers l'URL signée (S3 / Supabase Storage).
 * Utilise XMLHttpRequest pour suivre la progression de l'envoi sans dépendre de expo-file-system.
 */
export async function uploadFile(
  file: { uri: string; mimeType: string; sizeBytes: number },
  onProgress: (ratio: number) => void,
): Promise<Pick<UploadUrl, 'type' | 'storagePath'>> {
  const target = await requestUploadUrl({ mimeType: file.mimeType, sizeBytes: file.sizeBytes });

  try {
    const response = await fetch(file.uri);
    const blob = await response.blob();

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', target.uploadUrl);
      xhr.setRequestHeader('Content-Type', file.mimeType);

      xhr.upload.onprogress = (p) => {
        if (p.lengthComputable && p.total > 0) {
          onProgress(p.loaded / p.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error'));
      xhr.send(blob);
    });
  } catch {
    throw new ApiError(0, 'UPLOAD_FAILED', "L'envoi du fichier a échoué");
  }

  return { type: target.type, storagePath: target.storagePath };
}
