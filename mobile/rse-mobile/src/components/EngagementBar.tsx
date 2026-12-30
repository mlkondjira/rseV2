import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clearReaction, Engagement, REACTIONS, ReactionType, setReaction } from '../api/engagement';
import type { Post } from '../api/posts';
import { describeError } from '../auth/errorMessages';
import { subscribeEngagement } from '../realtime/bus';
import { CommentsSheet } from './CommentsSheet';
import { AppIcon } from './AppIcon';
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

export function EngagementBar({ post, readOnly = false }: { post: Post; readOnly?: boolean }) {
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
  const top = (Object.entries(eng.reactionCounts) as [ReactionType, number][])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => emojiOf(t)).join('');
  const mine = eng.myReaction ? REACTIONS.find((r) => r.type === eng.myReaction)! : null;
  const canComment = post.allowComments || eng.commentCount > 0;

  return (
    <View style={s.wrap}>
      {(total > 0 || eng.commentCount > 0) && (
        <View style={s.summary}>
          <Text style={s.summaryText}>{total > 0 ? `${top} ${total}` : ''}</Text>
          {eng.commentCount > 0 && (readOnly ? (
            <Text style={s.summaryText}>{eng.commentCount} commentaire{eng.commentCount > 1 ? 's' : ''}</Text>
          ) : (
            <Pressable onPress={() => setCommentsOpen(true)} accessibilityRole="button" hitSlop={8}>
              <Text style={s.summaryText}>{eng.commentCount} commentaire{eng.commentCount > 1 ? 's' : ''}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {pickerOpen && !readOnly && (
        <View style={s.picker} accessibilityRole="menu">
          {REACTIONS.map((r) => (
            <Pressable key={r.type} onPress={() => apply(r.type)} accessibilityRole="button" accessibilityLabel={r.label} style={s.pickerItem}>
              <Text style={s.pickerEmoji}>{r.emoji}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {!readOnly && <View style={s.actions}>
        {/* Appui = J'aime / retirer ; appui long = choisir une autre réaction */}
        <Pressable
          onPress={() => apply(eng.myReaction ? null : 'like')}
          onLongPress={() => setPickerOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel={mine ? `Votre réaction : ${mine.label}. Appuyez pour la retirer` : 'J’aime'}
          accessibilityHint="Appui long pour choisir une autre réaction"
          style={({ pressed }) => [s.action, !!mine && s.actionActive, pressed && s.pressed]}
        >
          <View style={s.actionContent}>
            <View style={s.actionMainRow}>
              {mine && mine.type !== 'like' ? (
                <Text style={s.likeEmoji}>{mine.emoji}</Text>
              ) : (
                <AppIcon
                  name="heart"
                  size={18}
                  color={mine?.type === 'like' ? '#E23D58' : '#64766C'}
                  filled={mine?.type === 'like'}
                  strokeWidth={2}
                />
              )}
              <Text style={[s.actionText, !!mine && s.actionTextActive, mine?.type === 'like' && s.likeTextLiked]}>
                {mine ? mine.label : 'J’aime'}
              </Text>
            </View>
            {!mine && <Text style={s.actionHint}>Maintenir pour réagir</Text>}
          </View>
        </Pressable>

        {canComment && (
          <Pressable
            onPress={() => setCommentsOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [s.action, pressed && s.pressed]}
          >
            <View style={s.actionMainRow}>
              <AppIcon name="comment" size={18} color="#64766C" strokeWidth={2} />
              <Text style={s.actionText}>{post.allowComments ? 'Commenter' : 'Commentaires'}</Text>
            </View>
          </Pressable>
        )}
      </View>}

      {!!error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}

      {commentsOpen && !readOnly && (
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
  wrap: { marginTop: 14, borderTopWidth: 1, borderTopColor: '#E9EFEB', paddingTop: 10 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, minHeight: 28 },
  summaryText: { fontSize: 12, color: '#718279', fontWeight: '600' },
  picker: {
    flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.card, borderRadius: 24,
    borderWidth: 1, borderColor: '#E5ECE7', paddingVertical: 3, marginBottom: 9, elevation: 4,
  },
  pickerItem: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  pickerEmoji: { fontSize: 28 },
  actions: { flexDirection: 'row', gap: 9 },
  action: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#F5F8F6', borderWidth: 1, borderColor: '#EEF2EF' },
  actionActive: { backgroundColor: '#E8F3ED', borderColor: '#D7EADF' },
  pressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  actionText: { fontSize: 14, fontWeight: '700', color: '#64766C' },
  actionTextActive: { color: '#176B5B' },
  actionContent: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  actionMainRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  likeEmoji: { fontSize: 18, lineHeight: 21 },
  likeTextLiked: { color: '#D8334F' },
  actionHint: { fontSize: 10, color: '#84938B', fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, marginTop: 6 },
});
