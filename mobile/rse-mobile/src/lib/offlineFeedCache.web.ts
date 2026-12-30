import type { FeedScope, Post } from '../api/posts';

export interface OfflineFeedSnapshot {
  userId: string;
  companyId: string | null;
  scope: FeedScope;
  cachedAt: string;
  pinned: Post[];
  items: Post[];
}

const scopes: FeedScope[] = ['company', 'store', 'team'];
const cacheKey = (scope: FeedScope) => `rse.offlineFeed.${scope}`;

export async function readOfflineFeed(scope: FeedScope): Promise<OfflineFeedSnapshot | null> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(cacheKey(scope)) : null;
    return raw ? (JSON.parse(raw) as OfflineFeedSnapshot) : null;
  } catch {
    return null;
  }
}

export async function writeOfflineFeed(snapshot: OfflineFeedSnapshot): Promise<void> {
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(cacheKey(snapshot.scope), JSON.stringify(snapshot));
  } catch {
    // Le fil en ligne doit rester utilisable même si le stockage local échoue.
  }
}

export async function clearOfflineFeed(): Promise<void> {
  try {
    if (typeof window !== 'undefined') {
      for (const scope of scopes) window.localStorage?.removeItem(cacheKey(scope));
    }
  } catch {
    // La déconnexion continue même si la suppression locale échoue.
  }
}
