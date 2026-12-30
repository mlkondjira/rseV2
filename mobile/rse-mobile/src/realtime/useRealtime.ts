import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { FeedScope } from '../api/posts';
import { publishEngagement } from './bus';
import { closeSocket, connectSocket, pauseSocket } from './socket';

const RESUME_REFRESH_AFTER_MS = 60_000;

interface Handlers {
  onNewPost: (scope: FeedScope) => void;   // nouvelle publication de l'audience
  onNewAbsence: () => void;                // nouveau signalement envoyé aux responsables
  onShiftSwapNew: (status: string) => void;
  onShiftSwapUpdated: (status: string) => void;
  onResume: () => void;                    // retour au premier plan après une longue absence
  onRevoked: (reason: string) => void;     // accès retiré : déconnexion immédiate
}

/**
 * Cycle de vie du temps réel pour l'écran du fil :
 *  - connecté tant que l'app est visible, coupé en arrière-plan (batterie, données) ;
 *  - au retour après > 60 s, on rafraîchit le fil (les signaux manqués ne sont pas rejoués) ;
 *  - coupé définitivement à la déconnexion (le composant est démonté).
 */
export function useRealtime(handlers: Handlers) {
  const ref = useRef(handlers);
  ref.current = handlers; // toujours les derniers handlers, sans reconnecter

  useEffect(() => {
    let closed = false;
    let revoked = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let backgroundedAt: number | null = null;

    const socket = connectSocket();

    socket.on('post:new', (e: { scope: FeedScope }) => ref.current.onNewPost(e.scope));
    socket.on('absence:new', () => ref.current.onNewAbsence());
    socket.on('shift-swap:new', (e: { status: string }) => ref.current.onShiftSwapNew(e.status));
    socket.on('shift-swap:updated', (e: { status: string }) => ref.current.onShiftSwapUpdated(e.status));
    socket.on('post:engagement', publishEngagement);
    socket.on('session:revoked', (e: { reason: string }) => { revoked = true; ref.current.onRevoked(e.reason); });
    // Le serveur coupe volontairement (changement de rôle/rattachement) : le client ne se reconnecte pas seul dans ce cas
    socket.on('disconnect', (reason: string) => {
      if (reason === 'io server disconnect' && !closed && !revoked) {
        retry = setTimeout(() => { if (!closed) socket.connect(); }, 1000);
      }
    });

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAt = Date.now();
        pauseSocket();
      } else if (state === 'active') {
        connectSocket();
        if (backgroundedAt && Date.now() - backgroundedAt > RESUME_REFRESH_AFTER_MS) ref.current.onResume();
        backgroundedAt = null;
      }
    });

    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      sub.remove();
      closeSocket();
    };
  }, []);
}
