import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError } from '../auth/errorMessages';
import { FeedScope, getFeed, Post } from '../api/posts';

const PAGE_SIZE = 15; // petites pages : économie de données sur réseau mobile

type Phase = 'idle' | 'loading' | 'refreshing' | 'loadingMore';
interface State {
  pinned: Post[];
  items: Post[];
  nextCursor: string | null;
  phase: Phase;
  error: string | null;
  loaded: boolean;
}
const initial: State = { pinned: [], items: [], nextCursor: null, phase: 'idle', error: null, loaded: false };

const mergeById = (a: Post[], b: Post[]) => {
  const seen = new Set(a.map((p) => p.id));
  return [...a, ...b.filter((p) => !seen.has(p.id))]; // évite les doublons si le fil a bougé entre 2 pages
};

/** Charge, rafraîchit et pagine le fil d'un onglet (Général / Magasin / Rayon). */
export function useFeed(scope: FeedScope) {
  const [state, setState] = useState<State>(initial);
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestId = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'more') => {
    const cur = stateRef.current;
    if (cur.phase !== 'idle') return;                    // une requête à la fois
    if (mode === 'more' && !cur.nextCursor) return;      // plus de page suivante

    const id = ++requestId.current;
    setState((s) => ({
      ...s, error: null,
      phase: mode === 'initial' ? 'loading' : mode === 'refresh' ? 'refreshing' : 'loadingMore',
    }));
    try {
      const res = await getFeed({ scope, limit: PAGE_SIZE, cursor: mode === 'more' ? cur.nextCursor! : undefined });
      if (id !== requestId.current) return;              // réponse obsolète ignorée
      setState((s) => ({
        pinned: mode === 'more' ? s.pinned : res.pinned,
        items: mode === 'more' ? mergeById(s.items, res.items) : res.items,
        nextCursor: res.nextCursor,
        phase: 'idle', error: null, loaded: true,
      }));
    } catch (e) {
      if (id !== requestId.current) return;
      // On garde les publications déjà affichées : l'erreur n'efface jamais le contenu
      setState((s) => ({ ...s, phase: 'idle', error: describeError(e).message }));
    }
  }, [scope]);

  useEffect(() => { void load('initial'); }, [load]);

  return { state, load };
}
