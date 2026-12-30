import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError } from '../auth/errorMessages';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FeedScope, getFeed, Post } from '../api/posts';
import { readOfflineFeed, writeOfflineFeed } from '../lib/offlineFeedCache';

const PAGE_SIZE = 15; // petites pages : économie de données sur réseau mobile

type Phase = 'idle' | 'loading' | 'refreshing' | 'loadingMore';
interface State {
  pinned: Post[];
  items: Post[];
  nextCursor: string | null;
  phase: Phase;
  error: string | null;
  loaded: boolean;
  offline: boolean;
  cachedAt: string | null;
}
const initial: State = {
  pinned: [], items: [], nextCursor: null, phase: 'idle', error: null, loaded: false, offline: false, cachedAt: null,
};

const mergeById = (a: Post[], b: Post[]) => {
  const seen = new Set(a.map((p) => p.id));
  return [...a, ...b.filter((p) => !seen.has(p.id))]; // évite les doublons si le fil a bougé entre 2 pages
};

/** Charge, rafraîchit et pagine le fil d'un onglet (Général / Magasin / Rayon). */
export function useFeed(scope: FeedScope) {
  const { session } = useAuth();
  const userId = session!.user.id;
  const companyId = session!.user.companyId;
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
      const pinned = mode === 'more' ? cur.pinned : res.pinned;
      const items = mode === 'more' ? mergeById(cur.items, res.items) : res.items;
      const cachedAt = new Date().toISOString();
      setState({
        pinned,
        items,
        nextCursor: res.nextCursor,
        phase: 'idle', error: null, loaded: true, offline: false, cachedAt,
      });
      // Une page récente par onglet suffit pour dépanner ; les médias ont des URL temporaires.
      void writeOfflineFeed({
        userId,
        companyId,
        scope,
        cachedAt,
        pinned: pinned.slice(0, 5).map(withoutRemoteMedia),
        items: items.slice(0, PAGE_SIZE).map(withoutRemoteMedia),
      });
    } catch (e) {
      if (id !== requestId.current) return;
      const isNetworkFailure = e instanceof ApiError && (e.code === 'NETWORK' || e.code === 'TIMEOUT');
      if (isNetworkFailure && cur.loaded && (cur.pinned.length > 0 || cur.items.length > 0)) {
        setState((s) => ({ ...s, phase: 'idle', error: null, offline: true }));
      } else if (isNetworkFailure) {
        const cached = await readOfflineFeed(scope);
        if (id !== requestId.current) return;
        if (cached && cached.userId === userId && cached.companyId === companyId && cached.scope === scope) {
          setState({
            pinned: cached.pinned,
            items: cached.items,
            nextCursor: null,
            phase: 'idle', error: null, loaded: true, offline: true, cachedAt: cached.cachedAt,
          });
        } else {
          setState((s) => ({ ...s, phase: 'idle', error: describeError(e).message, offline: false }));
        }
      } else {
        // Une erreur d'autorisation ou une session révoquée ne doit jamais servir de cache de secours.
        setState((s) => ({ ...s, phase: 'idle', error: describeError(e).message, offline: false }));
      }
    }
  }, [scope, userId, companyId]);

  useEffect(() => { void load('initial'); }, [load]);

  return { state, load };
}

function withoutRemoteMedia(post: Post): Post {
  return { ...post, media: post.media.map((media) => ({ ...media, url: null })) };
}
