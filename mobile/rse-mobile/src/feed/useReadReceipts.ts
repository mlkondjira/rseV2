import { useRef } from 'react';
import type { ListViewToken as ViewToken } from '@react-native/virtualized-lists';
import { markViewed, Post } from '../api/posts';

/**
 * Accusé de lecture automatique : une publication est "lue" quand elle reste visible ~1 s.
 *  - viewAreaCoveragePercentThreshold : un post plus haut que l'écran compte dès qu'il en couvre 50 %,
 *    un post court compte dès qu'il est entièrement visible.
 *  - Un Set évite de renvoyer la même lecture ; l'API est de toute façon idempotente.
 *  - En cas d'échec réseau, l'id est retiré du Set : nouvel essai à la prochaine apparition.
 * Les références doivent rester stables (exigence de FlatList) => useRef.
 * Ce hook vit dans l'écran du fil : il est réinitialisé à la déconnexion (téléphones partagés).
 */
export function useReadReceipts() {
  const sent = useRef(new Set<string>());

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    for (const token of viewableItems) {
      const post = token.item as Post | undefined;
      if (!post || sent.current.has(post.id)) continue;
      sent.current.add(post.id);
      markViewed(post.id).catch(() => sent.current.delete(post.id));
    }
  }).current;

  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50, minimumViewTime: 1000 }).current;

  return { onViewableItemsChanged, viewabilityConfig };
}
