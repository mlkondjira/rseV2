import {
  getInitialNotification, getMessaging, onMessage, onNotificationOpenedApp, onTokenRefresh,
  type RemoteMessage,
} from '@react-native-firebase/messaging';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureChannels, getFcmToken, registerDevice, requestPushPermission } from './push';

export interface PushMessage {
  type?: string;     // 'post' | 'test'
  title: string;
  body: string;
  scope?: string;    // onglet à ouvrir
  postId?: string;
  weekStart?: string; // type 'schedule' : semaine du planning publié
  status?: string;
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const toMessage = (m: RemoteMessage): PushMessage => ({
  type: str(m.data?.type),
  title: m.notification?.title ?? 'Nouvelle annonce',
  body: m.notification?.body ?? '',
  scope: str(m.data?.scope),
  postId: str(m.data?.postId),
  weekStart: str(m.data?.weekStart),
  status: str(m.data?.status),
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
  onOpenOperational?: (type: string, status?: string) => void,
) {
  const [banner, setBanner] = useState<PushMessage | null>(null);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen; // toujours la dernière version, sans réabonnement
  const onOpenScheduleRef = useRef(onOpenSchedule);
  onOpenScheduleRef.current = onOpenSchedule;
  const onOpenOperationalRef = useRef(onOpenOperational);
  onOpenOperationalRef.current = onOpenOperational;

  useEffect(() => {
    let active = true;
    const messaging = getMessaging();

    (async () => {
      await ensureChannels();
      if (!(await requestPushPermission())) return; // refus : l'employé verra les annonces à l'ouverture de l'app
      const token = await getFcmToken();
      if (active && token) await registerDevice(token);
    })().catch((e) => console.warn('Notifications indisponibles', e));

    const open = (m: RemoteMessage) => {
      const p = toMessage(m);
      if (p.type === 'post') onOpenRef.current(p.scope, p.postId);
      else if (p.type === 'schedule') onOpenScheduleRef.current?.(p.weekStart);
      else if (p.type === 'absence' || p.type === 'shift_swap') onOpenOperationalRef.current?.(p.type, p.status);
    };

    const offToken = onTokenRefresh(messaging, (token) => { registerDevice(token).catch(() => {}); });
    const offForeground = onMessage(messaging, async (message) => { setBanner(toMessage(message)); });
    const offOpened = onNotificationOpenedApp(messaging, open);
    getInitialNotification(messaging).then((message) => { if (message) open(message); }).catch(() => {});

    return () => { active = false; offToken(); offForeground(); offOpened(); };
  }, []);

  const dismiss = useCallback(() => setBanner(null), []);
  const openBanner = useCallback(() => {
    if (banner?.type === 'schedule') onOpenScheduleRef.current?.(banner.weekStart);
    else if (banner?.type === 'absence' || banner?.type === 'shift_swap') onOpenOperationalRef.current?.(banner.type, banner.status);
    else if (banner) onOpenRef.current(banner.scope, banner.postId);
    setBanner(null);
  }, [banner]);

  return { banner, dismiss, openBanner };
}
