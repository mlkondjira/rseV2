import { File, Paths } from 'expo-file-system';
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
const cacheFile = (scope: FeedScope) => new File(Paths.document, `rse-offline-feed-${scope}.json`);

export async function readOfflineFeed(scope: FeedScope): Promise<OfflineFeedSnapshot | null> {
  try {
    const file = cacheFile(scope);
    if (!file.exists) return null;
    return JSON.parse(await file.text()) as OfflineFeedSnapshot;
  } catch {
    return null;
  }
}

export async function writeOfflineFeed(snapshot: OfflineFeedSnapshot): Promise<void> {
  try {
    const file = cacheFile(snapshot.scope);
    if (!file.exists) file.create();
    await file.write(JSON.stringify(snapshot));
  } catch {
    // Le fil en ligne doit rester utilisable même si le stockage local échoue.
  }
}

export async function clearOfflineFeed(): Promise<void> {
  for (const scope of scopes) {
    try {
      const file = cacheFile(scope);
      if (file.exists) file.delete();
    } catch {
      // La déconnexion continue même si la suppression locale échoue.
    }
  }
}
