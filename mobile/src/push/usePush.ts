import messaging, { FirebaseMessagingTypes } from '@react-native-firebase/messaging';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureChannels, getFcmToken, registerDevice, requestPushPermission } from './push';

export interface PushMessage {
  type?: string;     // 'post' | 'test'
  title: string;
  body: string;
  scope?: string;    // onglet à ouvrir
  postId?: string;
  weekStart?: string; // type 'schedule' : semaine du planning publié
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const toMessage = (m: FirebaseMessagingTypes.RemoteMessage): PushMessage => ({
  type: str(m.data?.type),
  title: m.notification?.title ?? 'Nouvelle annonce',
  body: m.notification?.body ?? '',
  scope: str(m.data?.scope),
  postId: str(m.data?.postId),
  weekStart: str(m.data?.weekStart),
});

/**
 * Enregistre l'appareil auprès de l'API et écoute les notifications.
 *  - app au premier plan : FCM n'affiche rien tout seul => bannière dans l'app (PushBanner)
 *  - app en arrière-plan / fermée : le système affiche la notification ; un appui appelle onOpen
 * Les notifications ne doivent JAMAIS casser l'app : toute erreur est absorbée.
 */
export function usePush(
  onOpen: (scope?: string, postId?: string) => void,
  onOpenSchedule?: (weekStart?: string) => void, // appui sur « Planning disponible »
) {
  const [banner, setBanner] = useState<PushMessage | null>(null);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen; // toujours la dernière version, sans réabonnement
  const onOpenScheduleRef = useRef(onOpenSchedule);
  onOpenScheduleRef.current = onOpenSchedule;

  useEffect(() => {
    let active = true;

    (async () => {
      await ensureChannels();
      if (!(await requestPushPermission())) return; // refus : l'employé verra les annonces à l'ouverture de l'app
      const token = await getFcmToken();
      if (active && token) await registerDevice(token);
    })().catch((e) => console.warn('Notifications indisponibles', e));

    const open = (m: FirebaseMessagingTypes.RemoteMessage) => {
      const p = toMessage(m);
      if (p.type === 'post') onOpenRef.current(p.scope, p.postId);
      else if (p.type === 'schedule') onOpenScheduleRef.current?.(p.weekStart);
    };

    const offToken = messaging().onTokenRefresh((t) => { registerDevice(t).catch(() => {}); }); // FCM renouvelle les jetons
    const offForeground = messaging().onMessage(async (m) => { setBanner(toMessage(m)); });
    const offOpened = messaging().onNotificationOpenedApp(open);                                // appui, app en arrière-plan
    messaging().getInitialNotification().then((m) => { if (m) open(m); }).catch(() => {});      // appui, app fermée

    return () => { active = false; offToken(); offForeground(); offOpened(); };
  }, []);

  const dismiss = useCallback(() => setBanner(null), []);
  const openBanner = useCallback(() => {
    if (banner?.type === 'schedule') onOpenScheduleRef.current?.(banner.weekStart);
    else if (banner) onOpenRef.current(banner.scope, banner.postId);
    setBanner(null);
  }, [banner]);

  return { banner, dismiss, openBanner };
}
