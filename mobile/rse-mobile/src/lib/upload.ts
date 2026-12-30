import * as FileSystem from 'expo-file-system/legacy';
import { ApiError } from '../api/client';
import { requestUploadUrl, UploadUrl } from '../api/media';

/**
 * Envoie un fichier directement vers le stockage via une URL signée émise par l'API.
 * Le fichier est lu depuis le disque en flux (pas chargé en mémoire : important pour les vidéos).
 * NB : à valider au premier test contre votre projet Supabase (PUT binaire sur l'URL signée).
 */
export async function uploadFile(
  file: { uri: string; mimeType: string; sizeBytes: number },
  onProgress: (ratio: number) => void,
): Promise<Pick<UploadUrl, 'type' | 'storagePath'>> {
  const target = await requestUploadUrl({ mimeType: file.mimeType, sizeBytes: file.sizeBytes }); // ApiError propagée telle quelle

  try {
    const task = FileSystem.createUploadTask(
      target.uploadUrl,
      file.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': file.mimeType },
      },
      (p) => onProgress(p.totalBytesExpectedToSend > 0 ? p.totalBytesSent / p.totalBytesExpectedToSend : 0),
    );
    const res = await task.uploadAsync();
    if (!res || res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res?.status}`);
  } catch {
    throw new ApiError(0, 'UPLOAD_FAILED', "L'envoi du fichier a échoué");
  }
  return { type: target.type, storagePath: target.storagePath };
}
