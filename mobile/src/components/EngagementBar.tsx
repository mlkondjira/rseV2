import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clearReaction, Engagement, REACTIONS, ReactionType, setReaction } from '../api/engagement';
import type { Post } from '../api/posts';
import { describeError } from '../auth/errorMessages';
import { subscribeEngagement } from '../realtime/bus';
import { CommentsSheet } from './CommentsSheet';
import { colors } from './ui';

type Eng = Pick<Engagement, 'reactionCounts' | 'myReaction' | 'commentCount'>;
const fromPost = (p: Post): Eng => ({ reactionCounts: p.reactionCounts, myReaction: p.myReaction, commentCount: p.commentCount });
const emojiOf = (t: ReactionType) => REACTIONS.find((r) => r.type === t)!.emoji;

/** Compteurs locaux mis à jour de façon optimiste (instantané), puis recalés sur la réponse du serveur. */
function optimistic(e: Eng, next: ReactionType | null): Eng {
  const counts = { ...e.reactionCounts };
  if (e.myReaction) counts[e.myReaction] = Math.max(0, (counts[e.myReaction] ?? 1) - 1);
  if (next) counts[next] = (counts[next] ?? 0) + 1;
  return { ...e, reactionCounts: counts, myReaction: next };
}

export function EngagementBar({ post }: { post: Post }) {
  const [eng, setEng] = useState<Eng>(() => fromPost(post));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  // Un rafraîchissement du fil apporte des chiffres plus récents que l'état local
  useEffect(() => { setEng(fromPost(post)); }, [post.reactionCounts, post.myReaction, post.commentCount]);

  // Temps réel : les compteurs agrégés des autres employés (ma propre réaction n'y figure pas : on la garde).
  // Ignoré pendant un appui en cours pour ne pas écraser l'affichage optimiste.
  useEffect(
    () => subscribeEngagement(post.id, (e) => {
      if (!busy.current) setEng((cur) => ({ ...cur, reactionCounts: e.reactionCounts, commentCount: e.commentCount }));
    }),
    [post.id],
  );

  async function apply(next: ReactionType | null) {
    if (busy.current) return; // un seul appel à la fois : évite les états incohérents
    busy.current = true;
    setPickerOpen(false);
    setError(null);
    const previous = eng;
    setEng(optimistic(previous, next));
    try {
      const server = next ? await setReaction(post.id, next) : await clearReaction(post.id);
      setEng({ reactionCounts: server.reactionCounts, myReaction: server.myReaction, commentCount: server.commentCount });
    } catch (e) {
      setEng(previous); // annulation visible si le réseau échoue
      setError(describeError(e).message);
    } finally {
      busy.current = false;
    }
  }

  let total = 0; // boucle explicite : reduce() sur des valeurs possiblement undefined est source d'erreurs de typage
  for (const n of Object.values(eng.reactionCounts)) total += n ?? 0;
  const top = (Object.entries(eng.reactionCounts) as Array<[ReactionType, number]>)
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => emojiOf(t)).join('');
  const mine = eng.myReaction ? REACTIONS.find((r) => r.type === eng.myReaction)! : null;
  const canComment = post.allowComments || eng.commentCount > 0;

  return (
    <View style={s.wrap}>
      {(total > 0 || eng.commentCount > 0) && (
        <View style={s.summary}>
          <Text style={s.summaryText}>{total > 0 ? `${top} ${total}` : ''}</Text>
          {eng.commentCount > 0 && (
            <Pressable onPress={() => setCommentsOpen(true)} accessibilityRole="button" hitSlop={8}>
              <Text style={s.summaryText}>{eng.commentCount} commentaire{eng.commentCount > 1 ? 's' : ''}</Text>
            </Pressable>
          )}
        </View>
      )}

      {pickerOpen && (
        <View style={s.picker} accessibilityRole="menu">
          {REACTIONS.map((r) => (
            <Pressable key={r.type} onPress={() => apply(r.type)} accessibilityRole="button" accessibilityLabel={r.label} style={s.pickerItem}>
              <Text style={s.pickerEmoji}>{r.emoji}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={s.actions}>
        {/* Appui = J'aime / retirer ; appui long = choisir une autre réaction */}
        <Pressable
          onPress={() => apply(eng.myReaction ? null : 'like')}
          onLongPress={() => setPickerOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel={mine ? `Votre réaction : ${mine.label}. Appuyez pour la retirer` : 'J’aime'}
          accessibilityHint="Appui long pour choisir une autre réaction"
          style={({ pressed }) => [s.action, !!mine && s.actionActive, pressed && s.pressed]}
        >
          <Text style={[s.actionText, !!mine && s.actionTextActive]}>
            {mine ? `${mine.emoji} ${mine.label}` : '👍 J’aime'}
          </Text>
        </Pressable>

        {canComment && (
          <Pressable
            onPress={() => setCommentsOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [s.action, pressed && s.pressed]}
          >
            <Text style={s.actionText}>💬 {post.allowComments ? 'Commenter' : 'Commentaires'}</Text>
          </Pressable>
        )}
      </View>

      {!!error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}

      {commentsOpen && (
        <CommentsSheet
          postId={post.id}
          allowComments={post.allowComments}
          onClose={() => setCommentsOpen(false)}
          onCountChange={(d) => setEng((e) => ({ ...e, commentCount: Math.max(0, e.commentCount + d) }))}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 12, borderTopWidth: 1, borderTopColor: '#EEF0F4', paddingTop: 8 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  summaryText: { fontSize: 14, color: colors.muted },
  picker: {
    flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.card, borderRadius: 28,
    borderWidth: 1, borderColor: '#E3E7ED', paddingVertical: 4, marginBottom: 8, elevation: 3,
  },
  pickerItem: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  pickerEmoji: { fontSize: 28 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.bg },
  actionActive: { backgroundColor: colors.infoBg },
  pressed: { opacity: 0.7 },
  actionText: { fontSize: 15, fontWeight: '700', color: colors.muted },
  actionTextActive: { color: colors.info },
  error: { color: colors.danger, fontSize: 13, marginTop: 6 },
});
