import { api } from '../api/client';

/** Version Web : pas de canal de notification système */
export async function ensureChannels(): Promise<void> {}

/** Version Web : autorisation de notification (non bloquante) */
export async function requestPushPermission(): Promise<boolean> {
  return false;
}

export const getFcmToken = async (): Promise<string> => '';

export const registerDevice = async (_fcmToken: string) => null;

/** Version Web : pas de jeton FCM natif à révoquer */
export async function unregisterCurrentDevice(_remote: boolean): Promise<void> {}
