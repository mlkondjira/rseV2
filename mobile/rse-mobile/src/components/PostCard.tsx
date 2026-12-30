import React, { memo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { describeError } from '../auth/errorMessages';
import { acknowledgePost, getReadStats, Post, PostMedia, PostPoll, ReadStats, votePoll } from '../api/posts';
import { formatBytes, formatRelative, initials } from '../lib/format';
import { EngagementBar } from './EngagementBar';
import { AppIcon } from './AppIcon';
import { colors } from './ui';

const SCOPE_LABEL = { company: 'Général', store: 'Magasin', team: 'Rayon' } as const;
const LONG_TEXT = 280;

function openUrl(url: string | null) {
  if (!url) return;
  Linking.openURL(url).catch(() => Alert.alert('Impossible d’ouvrir ce fichier', 'Réessayez plus tard.'));
}

function Attachment({ media, offline }: { media: PostMedia; offline: boolean }) {
  const isVideo = media.type === 'video';
  const meta = [isVideo && media.durationSec ? `${media.durationSec} s` : null, formatBytes(media.sizeBytes)]
    .filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={() => openUrl(media.url)}
      disabled={!media.url}
      accessibilityRole="button"
      accessibilityLabel={`${isVideo ? 'Ouvrir la vidéo' : 'Ouvrir le document PDF'}, ${meta}`}
      style={({ pressed }) => [s.attachment, pressed && { opacity: 0.8 }]}
    >
      <View style={s.attachmentIconBox}>
        <AppIcon name={isVideo ? 'video' : 'file'} size={22} color="#176B5B" strokeWidth={2} />
      </View>
      <View style={s.flex}>
        <Text style={s.attachmentTitle}>{isVideo ? 'Vidéo' : 'Document PDF'}</Text>
        <Text style={s.attachmentMeta}>{meta}</Text>
      </View>
      <Text style={s.attachmentOpen}>{media.url ? 'Ouvrir' : offline ? 'Indisponible hors ligne' : 'Indisponible'}</Text>
    </Pressable>
  );
}

/** "Vu par X %" : chargé à la demande (une requête par carte demandée, pas une par carte affichée). */
function ReadStatsButton({ postId }: { postId: string }) {
  const [stats, setStats] = useState<ReadStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try { setStats(await getReadStats(postId)); }
    catch (e) { setError(describeError(e).message); }
    finally { setLoading(false); }
  }

  if (stats) {
    return (
      <Text style={s.stats} accessibilityLiveRegion="polite">
        Vu par {String(stats.readPercent).replace('.', ',')} % de l’équipe ({stats.viewedCount} sur {stats.audienceCount})
      </Text>
    );
  }
  return (
    <Pressable onPress={load} disabled={loading} accessibilityRole="button" hitSlop={8} style={s.statsButton}>
      {loading ? <ActivityIndicator size="small" color={colors.primary} />
        : <Text style={s.statsButtonText}>{error ?? 'Voir le taux de lecture'}</Text>}
    </Pressable>
  );
}

function PollCard({ postId, poll: initialPoll, readOnly = false }: { postId: string; poll: PostPoll; readOnly?: boolean }) {
  const [poll, setPoll] = useState<PostPoll>(initialPoll);
  const [votingId, setVotingId] = useState<string | null>(null);

  const hasVoted = Boolean(poll.myVoteOptionId);

  async function handleVote(optionId: string) {
    if (poll.isExpired || votingId) return;
    setVotingId(optionId);
    try {
      await votePoll(postId, optionId);
      const prevOptionId = poll.myVoteOptionId;
      const wasVoted = Boolean(prevOptionId);
      const newTotal = wasVoted ? poll.totalVotes : poll.totalVotes + 1;

      const newOptions = poll.options.map((opt) => {
        let count = opt.voteCount;
        if (opt.id === optionId && prevOptionId !== optionId) count += 1;
        if (prevOptionId && opt.id === prevOptionId && prevOptionId !== optionId) count = Math.max(0, count - 1);
        const percentage = newTotal > 0 ? Math.round((count / newTotal) * 100) : 0;
        return { ...opt, voteCount: count, percentage };
      });

      setPoll({
        ...poll,
        myVoteOptionId: optionId,
        totalVotes: newTotal,
        options: newOptions,
      });
    } catch (e: any) {
      Alert.alert('Erreur', e.message || 'Impossible d’enregistrer votre vote.');
    } finally {
      setVotingId(null);
    }
  }

  return (
    <View style={s.pollBox}>
      <View style={s.pollHeader}>
        <Text style={s.pollBadge}>📊 Sondage éclair</Text>
        <Text style={s.pollMeta}>
          {poll.isExpired ? 'Terminé' : `${poll.totalVotes} vote${poll.totalVotes > 1 ? 's' : ''}`}
        </Text>
      </View>

      <Text style={s.pollQuestion}>{poll.question}</Text>

      <View style={s.pollOptionsList}>
        {poll.options.map((option) => {
          const isSelected = poll.myVoteOptionId === option.id;
          const isCurrentVoting = votingId === option.id;

          return (
              <Pressable
              key={option.id}
              disabled={poll.isExpired || Boolean(votingId) || readOnly}
              onPress={() => handleVote(option.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected, disabled: poll.isExpired || Boolean(votingId) || readOnly }}
                accessibilityLabel={`${option.label}${hasVoted || poll.isExpired ? `, ${option.percentage} %` : ''}`}
              style={({ pressed }) => [
                s.pollOption,
                isSelected && s.pollOptionSelected,
                pressed && !poll.isExpired && { opacity: 0.8 },
              ]}
            >
              {(hasVoted || poll.isExpired) && (
                <View
                  style={[
                    s.pollProgressBar,
                    { width: `${option.percentage}%` },
                    isSelected && s.pollProgressBarSelected,
                  ]}
                />
              )}

              <View style={s.pollOptionContent}>
                <View style={s.pollOptionLeft}>
                  {isSelected ? (
                    <Text style={s.pollCheckmark}>✓</Text>
                  ) : (
                    <View style={s.pollRadioCircle} />
                  )}
                  <Text style={[s.pollOptionLabel, isSelected && s.pollOptionLabelSelected]}>
                    {option.label}
                  </Text>
                </View>

                {(hasVoted || poll.isExpired) && (
                  <Text style={[s.pollOptionPercent, isSelected && s.pollOptionPercentSelected]}>
                    {isCurrentVoting ? '...' : `${option.percentage}%`}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface Props { post: Post; canSeeStats: boolean; offline?: boolean }

export const PostCard = memo(function PostCard({ post, canSeeStats, offline = false }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [isAck, setIsAck] = useState(post.isAcknowledged ?? false);
  const [signing, setSigning] = useState(false);

  const isLong = post.body.length > LONG_TEXT;
  const images = post.media.filter((m) => m.type === 'image');
  const files = post.media.filter((m) => m.type !== 'image');
  const cover = images[0];

  async function handleAcknowledge() {
    setSigning(true);
    try {
      await acknowledgePost(post.id);
      setIsAck(true);
    } catch (e: any) {
      Alert.alert('Erreur', e.message || 'Impossible d’enregistrer votre signature.');
    } finally {
      setSigning(false);
    }
  }

  return (
    <View style={[s.card, post.isUrgent && s.cardUrgent, (post.requiresAcknowledgement && !isAck) && s.cardMandatory]}>
      <View style={s.header}>
        <View style={s.avatar}><Text style={s.avatarText}>{initials(post.author?.name ?? '?')}</Text></View>
        <View style={s.flex}>
          <Text style={s.author} numberOfLines={1}>{post.author?.name ?? 'Ancien employé'}</Text>
          <Text style={s.meta} numberOfLines={1}>
            {[post.author?.jobTitle, formatRelative(post.publishedAt)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>

      <View style={s.badges}>
        {post.isUrgent && <Text style={[s.badge, s.badgeUrgent]}>URGENT</Text>}
        {post.isPinned && <Text style={[s.badge, s.badgePinned]}>📌 Épinglé</Text>}
        {post.requiresAcknowledgement && (
          <Text style={[s.badge, s.badgeMandatory]}>🛡️ Consigne obligatoire</Text>
        )}
        <Text style={[s.badge, s.badgeScope]}>{SCOPE_LABEL[post.scope]}</Text>
      </View>

      {!!post.title && <Text style={s.title} accessibilityRole="header">{post.title}</Text>}
      {!!post.body && (
        <>
          <Text style={s.body} numberOfLines={expanded || !isLong ? undefined : 6}>{post.body}</Text>
          {isLong && (
            <Pressable onPress={() => setExpanded((e) => !e)} accessibilityRole="button" hitSlop={8}>
              <Text style={s.more}>{expanded ? 'Voir moins' : 'Voir plus'}</Text>
            </Pressable>
          )}
        </>
      )}

      {/* Une seule image affichée (données mobiles) ; les autres s'ouvrent au toucher */}
      {cover?.url && (
        <Pressable onPress={() => openUrl(cover.url)} accessibilityRole="imagebutton" accessibilityLabel="Ouvrir la photo">
          <Image source={{ uri: cover.url }} style={s.image} resizeMode="cover" />
          {images.length > 1 && <Text style={s.imageCount}>+{images.length - 1} photo{images.length > 2 ? 's' : ''}</Text>}
        </Pressable>
      )}
      {offline && images.length > 0 && <Text style={[s.attachmentMeta, { marginTop: 8 }]}>📷 Photo indisponible hors ligne</Text>}
      {files.map((m) => <Attachment key={m.id} media={m} offline={offline} />)}

      {/* Bloc Sondage Éclair */}
      {post.poll && (
        <PollCard postId={post.id} poll={post.poll} readOnly={offline} />
      )}

      {/* Bloc Accusé de réception obligatoire */}
      {post.requiresAcknowledgement && (
        <View style={isAck ? s.ackBoxSuccess : s.ackBoxPending}>
          {isAck ? (
            <View style={s.ackSuccessRow}>
              <AppIcon name="verified" size={18} color={colors.success} strokeWidth={2.2} />
              <Text style={s.ackSuccessLabel}>Consigne lue et validée par vos soins</Text>
            </View>
          ) : (
            <View>
              <View style={s.ackPendingHeader}>
                <View style={s.ackWarningIconBox}>
                  <AppIcon name="alert" size={20} color={colors.primary} strokeWidth={2.1} />
                </View>
                <View style={s.flex}>
                  <Text style={s.ackPendingTitle}>Signature obligatoire requise</Text>
                  <Text style={s.ackPendingDesc}>Confirmez avoir pris connaissance de cette consigne.</Text>
                </View>
              </View>
              <Pressable
                onPress={handleAcknowledge}
                disabled={signing || offline}
                style={({ pressed }) => [s.ackButton, pressed && { opacity: 0.85 }]}
              >
                {signing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={s.ackButtonText}>{offline ? 'Connexion requise pour signer' : 'J’ai lu et je valide cette consigne ✓'}</Text>
                )}
              </Pressable>
            </View>
          )}
        </View>
      )}

      <EngagementBar post={post} readOnly={offline} />
      {canSeeStats && <ReadStatsButton postId={post.id} />}
    </View>
  );
});

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.card, borderRadius: 22, padding: 18, marginHorizontal: 14, marginBottom: 16,
    borderWidth: 1, borderColor: '#E7EDE9', shadowColor: '#183B2E', shadowOpacity: 0.07, shadowRadius: 18,
    shadowOffset: { width: 0, height: 7 }, elevation: 2,
  },
  cardUrgent: { borderLeftWidth: 5, borderLeftColor: colors.danger },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  avatar: {
    width: 46, height: 46, borderRadius: 16, backgroundColor: '#E8F3ED', alignItems: 'center',
    justifyContent: 'center', marginRight: 12,
  },
  avatarText: { color: '#176B5B', fontWeight: '800', fontSize: 15 },
  author: { fontSize: 15, fontWeight: '700', color: colors.text, letterSpacing: -0.2 },
  meta: { fontSize: 12, color: colors.muted, marginTop: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 13 },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, overflow: 'hidden' },
  badgeUrgent: { backgroundColor: colors.danger, color: '#fff' },
  badgePinned: { backgroundColor: '#F3F0E5', color: '#856B2D' },
  badgeScope: { backgroundColor: '#F2F6F3', color: '#64766C' },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: 9, letterSpacing: -0.5, lineHeight: 26 },
  body: { fontSize: 15, lineHeight: 24, color: '#34463D' },
  more: { color: '#176B5B', fontWeight: '700', fontSize: 14, marginTop: 8, paddingVertical: 4 },
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16, marginTop: 14, backgroundColor: colors.surface },
  imageCount: {
    position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff',
    fontSize: 13, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, overflow: 'hidden',
  },
  attachment: {
    flexDirection: 'row', alignItems: 'center', minHeight: 68, marginTop: 10, padding: 12, borderRadius: 15,
    backgroundColor: '#F7FAF8', borderWidth: 1, borderColor: '#E7EDE9',
  },
  attachmentIconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#E8F3ED', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  attachmentTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  attachmentMeta: { fontSize: 13, color: colors.muted },
  attachmentOpen: { color: '#176B5B', fontWeight: '700', fontSize: 13 },
  statsButton: { marginTop: 12, minHeight: 32, justifyContent: 'center' },
  statsButtonText: { color: colors.primary, fontWeight: '600', fontSize: 14 },
  stats: { marginTop: 12, fontSize: 14, fontWeight: '600', color: colors.muted },
  cardMandatory: { borderLeftWidth: 5, borderLeftColor: colors.primary },
  badgeMandatory: { backgroundColor: colors.infoBg, color: colors.info },
  ackBoxSuccess: { backgroundColor: '#EFF8F2', borderWidth: 1, borderColor: '#CBE8D5', borderRadius: 15, padding: 14, marginTop: 14 },
  ackSuccessRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ackCheckIcon: { fontSize: 16, color: colors.success, fontWeight: '800' },
  ackSuccessLabel: { fontSize: 13, color: colors.success, fontWeight: '700' },
  ackBoxPending: { backgroundColor: '#F6FAF7', borderWidth: 1, borderColor: '#B7D8C6', borderRadius: 16, padding: 15, marginTop: 14 },
  ackPendingHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  ackWarningIconBox: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.infoBg, alignItems: 'center', justifyContent: 'center' },
  ackPendingTitle: { fontSize: 14, fontWeight: '800', color: colors.primary },
  ackPendingDesc: { fontSize: 12, color: colors.muted, marginTop: 1 },
  ackButton: { backgroundColor: '#176B5B', paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  ackButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pollBox: {
    backgroundColor: '#F8FAF9', borderWidth: 1, borderColor: '#E7EDE9', borderRadius: 17,
    padding: 15, marginTop: 14,
  },
  pollHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  pollBadge: { fontSize: 12, fontWeight: '700', color: '#176B5B', backgroundColor: '#E7F3ED', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  pollMeta: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  pollQuestion: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 12 },
  pollOptionsList: { gap: 8 },
  pollOption: {
    minHeight: 52, borderRadius: 13, borderWidth: 1, borderColor: '#E2EAE5',
    backgroundColor: colors.card, overflow: 'hidden', justifyContent: 'center', position: 'relative',
  },
  pollOptionSelected: { borderColor: colors.primary, backgroundColor: colors.infoBg },
  pollProgressBar: {
    position: 'absolute', top: 0, bottom: 0, left: 0,
    backgroundColor: colors.border, borderRadius: 8,
  },
  pollProgressBarSelected: { backgroundColor: '#D9EEE3' },
  pollOptionContent: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10, zIndex: 1,
  },
  pollOptionLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  pollRadioCircle: {
    width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.muted,
  },
  pollCheckmark: {
    fontSize: 16, fontWeight: '800', color: colors.primary, width: 18, textAlign: 'center',
  },
  pollOptionLabel: { fontSize: 14, fontWeight: '600', color: colors.text, flex: 1 },
  pollOptionLabelSelected: { fontWeight: '700', color: colors.primary },
  pollOptionPercent: { fontSize: 13, fontWeight: '700', color: colors.muted, marginLeft: 8 },
  pollOptionPercentSelected: { color: colors.primary },
});
