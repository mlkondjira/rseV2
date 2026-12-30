import notifee, { AndroidImportance } from '@notifee/react-native';
import { AuthorizationStatus, deleteToken, getMessaging, getToken, requestPermission } from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import { api } from '../api/client';

/** Canal Android "urgent" (importance haute = bannière + son). Le serveur y envoie via channelId: 'urgent'. */
export async function ensureChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await notifee.createChannel({ id: 'urgent', name: 'Annonces urgentes', importance: AndroidImportance.HIGH });
}

/** Android 13+ et iOS demandent une autorisation explicite. Un refus ne bloque jamais l'app. */
export async function requestPushPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) >= 33) {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      return r === PermissionsAndroid.RESULTS.GRANTED;
    }
    return true; // avant Android 13 : autorisé par défaut
  }
  const status = await requestPermission(getMessaging());
  return status === AuthorizationStatus.AUTHORIZED || status === AuthorizationStatus.PROVISIONAL;
}

export const getFcmToken = () => getToken(getMessaging());

export const registerDevice = (fcmToken: string) =>
  api<null>('/devices', { method: 'POST', body: { fcmToken, platform: Platform.OS === 'ios' ? 'ios' : 'android' } });

/**
 * À la déconnexion : retire l'appareil côté serveur PUIS supprime le jeton localement.
 * => sur un téléphone partagé, le prochain employé reçoit un jeton neuf et l'ancien ne reçoit plus rien.
 * `remote = false` quand la session est déjà invalide (compte désactivé, token révoqué) : le serveur a déjà fait le ménage.
 * Meilleur effort avec délai maximum de 3 s : la déconnexion ne doit jamais rester bloquée par le réseau.
 */
export async function unregisterCurrentDevice(remote: boolean): Promise<void> {
  const run = async () => {
    if (remote) {
      const messaging = getMessaging();
      const fcmToken = await getToken(messaging);
      await api<null>('/devices/unregister', { method: 'POST', body: { fcmToken } });
    }
    await deleteToken(getMessaging());
  };
  try {
    await Promise.race([run(), new Promise<void>((resolve) => setTimeout(resolve, 3000))]);
  } catch {
    /* sans importance : le jeton mort sera purgé au prochain envoi */
  }
}
