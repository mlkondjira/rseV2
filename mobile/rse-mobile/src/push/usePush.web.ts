import { useCallback, useState } from 'react';

export interface PushMessage {
  type?: string;     // 'post' | 'test'
  title: string;
  body: string;
  scope?: string;    // onglet à ouvrir
  postId?: string;
  weekStart?: string; // type 'schedule' : semaine du planning publié
}

/**
 * Version Web du hook de push notifications.
 * Pas de FCM natif dans le navigateur, retour d'état inoffensif.
 */
export function usePush(
  _onOpen: (scope?: string, postId?: string) => void,
  _onOpenSchedule?: (weekStart?: string) => void,
) {
  const [banner, setBanner] = useState<PushMessage | null>(null);
  const dismiss = useCallback(() => setBanner(null), []);
  const openBanner = useCallback(() => setBanner(null), []);

  return { banner, dismiss, openBanner };
}
