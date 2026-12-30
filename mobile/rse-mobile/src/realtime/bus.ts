import type { ReactionType } from '../api/engagement';

/** Petit bus local : le socket publie les compteurs d'un post, la carte concernée (si affichée) s'abonne. */
export interface EngagementEvent {
  postId: string;
  reactionCounts: Partial<Record<ReactionType, number>>;
  commentCount: number;
}
type Listener = (e: EngagementEvent) => void;
const listeners = new Map<string, Set<Listener>>();

export function subscribeEngagement(postId: string, fn: Listener): () => void {
  if (!listeners.has(postId)) listeners.set(postId, new Set());
  listeners.get(postId)!.add(fn);
  return () => {
    const set = listeners.get(postId);
    set?.delete(fn);
    if (set && set.size === 0) listeners.delete(postId);
  };
}

export const publishEngagement = (e: EngagementEvent) => listeners.get(e.postId)?.forEach((fn) => fn(e));
