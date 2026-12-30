import React, { memo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { describeError } from '../auth/errorMessages';
import { getReadStats, Post, PostMedia, ReadStats } from '../api/posts';
import { formatBytes, formatRelative, initials } from '../lib/format';
import { EngagementBar } from './EngagementBar';
import { colors } from './ui';

const SCOPE_LABEL = { company: 'Général', store: 'Magasin', team: 'Rayon' } as const;
const LONG_TEXT = 280;

function openUrl(url: string | null) {
  if (!url) return;
  Linking.openURL(url).catch(() => Alert.alert('Impossible d’ouvrir ce fichier', 'Réessayez plus tard.'));
}

function Attachment({ media }: { media: PostMedia }) {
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
      <Text style={s.attachmentIcon}>{isVideo ? '▶' : '📄'}</Text>
      <View style={s.flex}>
        <Text style={s.attachmentTitle}>{isVideo ? 'Vidéo' : 'Document PDF'}</Text>
        <Text style={s.attachmentMeta}>{meta}</Text>
      </View>
      <Text style={s.attachmentOpen}>Ouvrir</Text>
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

interface Props { post: Post; canSeeStats: boolean }

export const PostCard = memo(function PostCard({ post, canSeeStats }: Props) {
  const [expanded, setExpanded] = useState(false);
  const isLong = post.body.length > LONG_TEXT;
  const images = post.media.filter((m) => m.type === 'image');
  const files = post.media.filter((m) => m.type !== 'image');
  const cover = images[0];

  return (
    <View style={[s.card, post.isUrgent && s.cardUrgent]}>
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
      {files.map((m) => <Attachment key={m.id} media={m} />)}

      <EngagementBar post={post} />
      {canSeeStats && <ReadStatsButton postId={post.id} />}
    </View>
  );
});

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.card, borderRadius: 16, padding: 16, marginHorizontal: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#E3E7ED',
  },
  cardUrgent: { borderLeftWidth: 5, borderLeftColor: colors.danger },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  avatar: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.infoBg, alignItems: 'center',
    justifyContent: 'center', marginRight: 12,
  },
  avatarText: { color: colors.info, fontWeight: '800', fontSize: 15 },
  author: { fontSize: 16, fontWeight: '700', color: colors.text },
  meta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  badge: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  badgeUrgent: { backgroundColor: colors.danger, color: '#fff' },
  badgePinned: { backgroundColor: '#FFF4D6', color: '#7A5A00' },
  badgeScope: { backgroundColor: '#EEF0F4', color: colors.muted },
  title: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: 6 },
  body: { fontSize: 16, lineHeight: 23, color: colors.text },
  more: { color: colors.primary, fontWeight: '600', fontSize: 15, marginTop: 6 },
  image: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, marginTop: 12, backgroundColor: '#E3E7ED' },
  imageCount: {
    position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff',
    fontSize: 13, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, overflow: 'hidden',
  },
  attachment: {
    flexDirection: 'row', alignItems: 'center', minHeight: 56, marginTop: 10, padding: 12, borderRadius: 12,
    backgroundColor: colors.bg, borderWidth: 1, borderColor: '#E3E7ED',
  },
  attachmentIcon: { fontSize: 22, marginRight: 12 },
  attachmentTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  attachmentMeta: { fontSize: 13, color: colors.muted },
  attachmentOpen: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  statsButton: { marginTop: 12, minHeight: 32, justifyContent: 'center' },
  statsButtonText: { color: colors.primary, fontWeight: '600', fontSize: 14 },
  stats: { marginTop: 12, fontSize: 14, fontWeight: '600', color: colors.muted },
});
