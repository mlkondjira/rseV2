import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Linking, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, Modal, RefreshControl,
} from 'react-native';
import { deleteSchedule, listSchedules, Schedule, updateSchedule } from '../api/schedules';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { ScheduleEditor } from '../components/ScheduleEditor';
import { Banner, colors, LinkButton } from '../components/ui';
import { formatBytes } from '../lib/format';
import { addWeeks, currentMonday, formatWeek, mondayOf } from '../lib/week';

const open = (url: string | null) => {
  if (url) Linking.openURL(url).catch(() => Alert.alert('Impossible d’ouvrir ce fichier', 'Réessayez plus tard.'));
};

/** Planning de la semaine : l'employé voit celui de son équipe, le manager gère ceux de son magasin. */
export function ScheduleScreen({ initialWeek, onClose }: { initialWeek?: string; onClose: () => void }) {
  const { session } = useAuth();
  const role = session!.user.role;
  const canManage = role === 'hr_admin' || role === 'store_manager';
  const thisWeek = currentMonday();

  const [week, setWeek] = useState(initialWeek ? mondayOf(initialWeek) : thisWeek);
  const [items, setItems] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ schedule?: Schedule } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async (pull = false) => {
    const id = ++requestId.current; // ignore les réponses d'une semaine déjà quittée
    pull ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const r = await listSchedules(week);
      if (id === requestId.current) setItems(r.items);
    } catch (e) {
      if (id === requestId.current) setError(describeError(e).message);
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [week]);
  useEffect(() => { void load(); }, [load]);

  async function toggle(s: Schedule) {
    setBusyId(s.id);
    try {
      const updated = await updateSchedule(s.id, { status: s.status === 'published' ? 'draft' : 'published' });
      setItems((list) => list.map((x) => (x.id === s.id ? updated : x)));
    } catch (e) { setError(describeError(e).message); }
    finally { setBusyId(null); }
  }

  function confirmDelete(s: Schedule) {
    Alert.alert('Supprimer ce planning ?', `${s.teamName ?? 'Tout le magasin'} · semaine du ${formatWeek(s.weekStart)}`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer', style: 'destructive',
        onPress: async () => {
          setBusyId(s.id);
          try { await deleteSchedule(s.id); setItems((list) => list.filter((x) => x.id !== s.id)); }
          catch (e) { setError(describeError(e).message); }
          finally { setBusyId(null); }
        },
      },
    ]);
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">Planning</Text>
          {canManage && <LinkButton title="＋ Ajouter" onPress={() => setEditor({})} />}
          <LinkButton title="Fermer" onPress={onClose} />
        </View>

        <View style={s.weekBar}>
          <Pressable onPress={() => setWeek(addWeeks(week, -1))} accessibilityRole="button" accessibilityLabel="Semaine précédente" style={s.nav}>
            <Text style={s.navText}>‹</Text>
          </Pressable>
          <View style={s.weekLabel}>
            <Text style={s.weekText}>{formatWeek(week)}</Text>
            {week === thisWeek
              ? <Text style={s.weekSub}>Cette semaine</Text>
              : <Pressable onPress={() => setWeek(thisWeek)} accessibilityRole="button" hitSlop={8}><Text style={s.weekLink}>Revenir à cette semaine</Text></Pressable>}
          </View>
          <Pressable onPress={() => setWeek(addWeeks(week, 1))} accessibilityRole="button" accessibilityLabel="Semaine suivante" style={s.nav}>
            <Text style={s.navText}>›</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />}
        >
          {error && <Banner kind="error" text={error} />}
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : items.length === 0 ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{canManage ? 'Aucun planning pour cette semaine' : 'Pas encore de planning publié'}</Text>
              <Text style={s.emptyText}>
                {canManage ? 'Touchez « ＋ Ajouter » pour créer celui d’une équipe.' : 'Vous serez prévenu dès que votre responsable le publie. Tirez vers le bas pour actualiser.'}
              </Text>
            </View>
          ) : items.map((it) => (
            <View key={it.id} style={s.card}>
              <View style={s.cardHead}>
                <View style={s.flex}>
                  <Text style={s.team}>{it.teamName ?? 'Tout le magasin'}</Text>
                  {canManage && !!it.storeName && <Text style={s.store}>{it.storeName}</Text>}
                </View>
                {canManage && (
                  <Text style={[s.badge, it.status === 'published' ? s.badgeOn : s.badgeDraft]}>
                    {it.status === 'published' ? 'Publié' : 'Brouillon'}
                  </Text>
                )}
              </View>

              {!!it.title && <Text style={s.cardTitle}>{it.title}</Text>}
              {!!it.notes && <Text style={s.notes}>{it.notes}</Text>}

              {it.file && (it.file.mimeType.startsWith('image/') && it.file.url ? (
                <Pressable onPress={() => open(it.file!.url)} accessibilityRole="imagebutton" accessibilityLabel="Ouvrir le planning en grand">
                  <Image source={{ uri: it.file.url }} style={s.image} resizeMode="cover" />
                </Pressable>
              ) : (
                <Pressable onPress={() => open(it.file!.url)} disabled={!it.file.url} accessibilityRole="button" style={s.fileRow}>
                  <Text style={s.fileIcon}>📄</Text>
                  <View style={s.flex}>
                    <Text style={s.fileTitle}>Planning (PDF)</Text>
                    <Text style={s.fileMeta}>{formatBytes(it.file.sizeBytes)}</Text>
                  </View>
                  <Text style={s.fileOpen}>Ouvrir</Text>
                </Pressable>
              ))}

              {canManage && (
                <View style={s.actions}>
                  <Pressable onPress={() => setEditor({ schedule: it })} disabled={busyId === it.id} accessibilityRole="button" style={s.action}>
                    <Text style={s.actionText}>Modifier</Text>
                  </Pressable>
                  <Pressable onPress={() => toggle(it)} disabled={busyId === it.id} accessibilityRole="button" style={s.action}>
                    {busyId === it.id ? <ActivityIndicator size="small" color={colors.primary} />
                      : <Text style={s.actionText}>{it.status === 'published' ? 'Retirer' : 'Publier'}</Text>}
                  </Pressable>
                  <Pressable onPress={() => confirmDelete(it)} disabled={busyId === it.id} accessibilityRole="button" style={s.action}>
                    <Text style={[s.actionText, { color: colors.danger }]}>Supprimer</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
        </ScrollView>

        {editor && (
          <ScheduleEditor
            week={week}
            schedule={editor.schedule}
            onClose={() => setEditor(null)}
            onSaved={() => { setEditor(null); void load(); }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', color: colors.text },
  weekBar: { flexDirection: 'row', alignItems: 'center', margin: 16, marginBottom: 8, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: '#E3E7ED' },
  nav: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 30, color: colors.primary, fontWeight: '700' },
  weekLabel: { flex: 1, alignItems: 'center' },
  weekText: { fontSize: 18, fontWeight: '800', color: colors.text },
  weekSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  weekLink: { fontSize: 13, color: colors.primary, fontWeight: '600', marginTop: 2 },
  content: { padding: 16, paddingTop: 8, paddingBottom: 48 },
  empty: { alignItems: 'center', marginTop: 48, paddingHorizontal: 16 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.text, textAlign: 'center', marginBottom: 6 },
  emptyText: { fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 21 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#E3E7ED' },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  team: { fontSize: 18, fontWeight: '800', color: colors.text },
  store: { fontSize: 13, color: colors.muted, marginTop: 2 },
  badge: { fontSize: 12, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  badgeOn: { backgroundColor: '#DDF3E4', color: '#17692F' },
  badgeDraft: { backgroundColor: '#FFF4D6', color: '#7A5A00' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 },
  notes: { fontSize: 16, lineHeight: 23, color: colors.text },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 12, marginTop: 12, backgroundColor: '#E3E7ED' },
  fileRow: { flexDirection: 'row', alignItems: 'center', minHeight: 56, marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: '#E3E7ED' },
  fileIcon: { fontSize: 22, marginRight: 12 },
  fileTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  fileMeta: { fontSize: 13, color: colors.muted },
  fileOpen: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14, borderTopWidth: 1, borderTopColor: '#EEF0F4', paddingTop: 10 },
  action: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.bg },
  actionText: { fontSize: 15, fontWeight: '700', color: colors.primary },
});
