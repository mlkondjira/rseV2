import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator, FlatList, ListRenderItem, Platform, Pressable, RefreshControl, StyleSheet, Text, View,
} from 'react-native';
import type { FeedScope, Post } from '../api/posts';
import { useFeed } from '../feed/useFeed';
import type { useReadReceipts } from '../feed/useReadReceipts';
import { PostCard } from './PostCard';
import { Banner, colors, LinkButton, PrimaryButton } from './ui';

interface Props {
  scope: FeedScope;
  canSeeStats: boolean;
  receipts: ReturnType<typeof useReadReceipts>;
  refreshSignal: number;      // incrémenté par le parent : publication, "Afficher", retour au premier plan
  newCount: number;           // nouvelles publications signalées en temps réel, pas encore affichées
  onShowNew: () => void;
  onRefreshed: () => void;    // le fil vient d'être rafraîchi : le parent remet la pastille à zéro
}

export function FeedList({ scope, canSeeStats, receipts, refreshSignal, newCount, onShowNew, onRefreshed }: Props) {
  const { state, load } = useFeed(scope);
  const listRef = useRef<FlatList<Post>>(null);
  const onRefreshedRef = useRef(onRefreshed);
  onRefreshedRef.current = onRefreshed;

  // Rafraîchit et remonte en haut (le 1er rendu est ignoré : le chargement initial s'en charge)
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    onRefreshedRef.current();
    void load('refresh');
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [refreshSignal, load]);

  const data = useMemo(() => [...state.pinned, ...state.items], [state.pinned, state.items]); // épinglés d'abord

  const renderItem: ListRenderItem<Post> = useCallback(
    ({ item }) => <PostCard post={item} canSeeStats={canSeeStats && !state.offline} offline={state.offline} />,
    [canSeeStats, state.offline],
  );

  // 1er chargement : spinner, ou écran d'erreur avec "Réessayer" si rien n'a pu être chargé
  if (!state.loaded) {
    if (state.error) {
      return (
        <View style={s.center}>
          <Banner kind="error" text={state.error} />
          <PrimaryButton title="Réessayer" onPress={() => load('initial')} />
        </View>
      );
    }
    return <View style={s.center}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={s.fill}>
      <FlatList
        ref={listRef}
        data={data}
        keyExtractor={(p) => p.id}
        renderItem={renderItem}
        onViewableItemsChanged={state.offline ? undefined : receipts.onViewableItemsChanged}
        viewabilityConfig={receipts.viewabilityConfig}
        onEndReached={() => load('more')}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={state.phase === 'refreshing'}
            onRefresh={() => { onRefreshed(); void load('refresh'); }}
            tintColor={colors.primary}
          />
        }
        // Réglages pour téléphones d'entrée de gamme
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        contentContainerStyle={data.length === 0 ? s.emptyContainer : s.listContent}
        ListHeaderComponent={data.length > 0 && (state.offline || (state.error && state.phase === 'idle')) ? (
          <View style={s.bannerWrap}>
            {state.offline && <Banner kind="info" text={`Mode hors ligne · publications enregistrées le ${state.cachedAt ? new Date(state.cachedAt).toLocaleString('fr-FR') : 'dernier accès'}. Les photos, documents, signatures et interactions nécessitent une connexion.`} />}
            {state.error && state.phase === 'idle' && <Banner kind="error" text={state.error} />}
          </View>
        ) : undefined}
        ListEmptyComponent={
          <View style={s.center}>
            <Text style={s.emptyTitle}>{state.offline ? 'Aucune publication enregistrée hors ligne' : 'Aucune publication pour le moment'}</Text>
            <Text style={s.emptyText}>{state.offline ? 'Reconnectez-vous pour charger le fil.' : 'Tirez vers le bas pour actualiser.'}</Text>
          </View>
        }
        ListFooterComponent={
          state.phase === 'loadingMore' ? <ActivityIndicator style={s.footer} color={colors.primary} />
          : state.error && data.length > 0 && state.nextCursor ? <LinkButton title="Réessayer de charger la suite" onPress={() => load('more')} />
          : <View style={s.footer} />
        }
      />

      {/* Temps réel : on ne change pas la liste sous les doigts de l'employé, on lui propose de l'actualiser */}
      {newCount > 0 && !state.offline && (
        <Pressable onPress={onShowNew} accessibilityRole="button" accessibilityLiveRegion="polite" style={s.pill}>
          <Text style={s.pillText}>↑ {newCount} nouvelle{newCount > 1 ? 's' : ''} publication{newCount > 1 ? 's' : ''}</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  listContent: { paddingTop: 4, paddingBottom: 88 },
  emptyContainer: { flexGrow: 1 },
  bannerWrap: { paddingHorizontal: 16 },
  footer: { height: 32, marginVertical: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginBottom: 6, textAlign: 'center' },
  emptyText: { fontSize: 15, color: colors.muted, textAlign: 'center' },
  pill: {
    position: 'absolute', top: 8, alignSelf: 'center', minHeight: 44, paddingHorizontal: 18, borderRadius: 22,
    backgroundColor: colors.primary, justifyContent: 'center', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
  },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
