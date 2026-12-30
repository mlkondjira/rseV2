import { api } from './client';

export interface UploadUrl {
  type: 'image' | 'video' | 'pdf';
  storagePath: string; // à renvoyer dans POST /posts une fois le fichier envoyé
  uploadUrl: string;   // URL signée : PUT du fichier directement vers le stockage
}

export const requestUploadUrl = (body: { mimeType: string; sizeBytes: number }) =>
  api<UploadUrl>('/media/upload-url', { method: 'POST', body });

export interface Org {
  stores: Array<{ id: string; name: string; code: string }>;
  departments: Array<{ id: string; name: string; storeId: string }>;
}
export const getOrg = () => api<Org>('/org');
