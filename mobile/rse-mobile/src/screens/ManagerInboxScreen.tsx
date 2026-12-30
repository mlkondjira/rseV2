import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AbsenceItem, getPendingTeamAbsences, updateAbsenceStatus } from '../api/absences';
import { decideShiftSwap, listShiftSwaps, ShiftSwap } from '../api/shifts';
import { colors } from '../components/ui';

type Tab = 'absences' | 'swaps';
type Decision = 'approved' | 'rejected';

interface Props {
  onClose: () => void;
  onTasksChanged: (count: number) => void;
}

const absenceLabel = (item: AbsenceItem) => {
  if (item.type === 'late') {
    return `Retard annoncé${item.estimated_delay_minutes ? ` · environ ${item.estimated_delay_minutes} min` : ''}`;
  }
  return item.type === 'transport' ? 'Imprévu de transport' : 'Absence signalée';
};

function formatDate(value?: string | null) {
  if (!value) return 'Date inconnue';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date inconnue'
    : date.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function ManagerInboxScreen({ onClose, onTasksChanged }: Props) {
  const [tab, setTab] = useState<Tab>('absences');
  const [absences, setAbsences] = useState<AbsenceItem[]>([]);
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [absenceNotes, setAbsenceNotes] = useState<Record<string, string>>({});
  const [swapNotes, setSwapNotes] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<{ id: string; decision: Decision } | null>(null);

  const load = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [absenceResult, swapResult] = await Promise.all([
        getPendingTeamAbsences(),
        listShiftSwaps('managed'),
      ]);
      setAbsences(absenceResult.items ?? []);
      setSwaps(swapResult.filter((item) => item.status === 'pending_manager'));
      onTasksChanged((absenceResult.items?.length ?? 0) + swapResult.filter((item) => item.status === 'pending_manager').length);
    } catch (e: any) {
      setError(e?.message || 'Impossible de charger les demandes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onTasksChanged]);

  useEffect(() => { void load(); }, [load]);

  async function acknowledge(item: AbsenceItem) {
    setBusyId(item.id);
    try {
      await updateAbsenceStatus(item.id, 'acknowledged', absenceNotes[item.id]);
      const next = absences.filter((entry) => entry.id !== item.id);
      setAbsences(next);
      setAbsenceNotes((notes) => { const copy = { ...notes }; delete copy[item.id]; return copy; });
      onTasksChanged(next.length + swaps.length);
    } catch (e: any) {
      setError(e?.message || 'Impossible de mettre le signalement à jour.');
    } finally {
      setBusyId(null);
    }
  }

  async function decideSwap(swap: ShiftSwap, decision: Decision) {
    setBusyId(swap.id);
    setConfirming(null);
    try {
      await decideShiftSwap(swap.id, decision, swapNotes[swap.id]);
      const next = swaps.filter((entry) => entry.id !== swap.id);
      setSwaps(next);
      setSwapNotes((notes) => { const copy = { ...notes }; delete copy[swap.id]; return copy; });
      onTasksChanged(absences.length + next.length);
    } catch (e: any) {
      setError(e?.message || 'Impossible de traiter cet échange.');
      void load(true);
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = absences.length + swaps.length;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer la liste à traiter" style={s.closeButton}>
            <Text style={s.closeText}>‹</Text>
          </Pressable>
          <View style={s.headerCopy}>
            <Text style={s.title}>À traiter</Text>
            <Text style={s.subtitle}>{pendingCount ? `${pendingCount} demande${pendingCount > 1 ? 's' : ''} en attente` : 'Votre équipe est à jour'}</Text>
          </View>
          <View style={s.countBadge}><Text style={s.countText}>{pendingCount > 99 ? '99+' : pendingCount}</Text></View>
        </View>

        <View style={s.tabs} accessibilityRole="tablist">
          <Pressable onPress={() => setTab('absences')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'absences' }} style={[s.tab, tab === 'absences' && s.tabActive]}>
            <Text numberOfLines={1} style={[s.tabText, tab === 'absences' && s.tabTextActive]}>Absences · {absences.length}</Text>
          </Pressable>
          <Pressable onPress={() => setTab('swaps')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'swaps' }} style={[s.tab, tab === 'swaps' && s.tabActive]}>
            <Text numberOfLines={1} style={[s.tabText, tab === 'swaps' && s.tabTextActive]}>Échanges · {swaps.length}</Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={s.center}><ActivityIndicator size="large" color={colors.primary} /><Text style={s.loadingText}>Chargement des demandes…</Text></View>
        ) : (
          <ScrollView
            contentContainerStyle={s.content}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} colors={[colors.primary]} />}
            keyboardShouldPersistTaps="handled"
          >
            {!!error && (
              <View style={s.errorBox}>
                <Text style={s.errorText}>{error}</Text>
                <Pressable onPress={() => void load(true)} accessibilityRole="button"><Text style={s.retry}>Réessayer</Text></Pressable>
              </View>
            )}

            {tab === 'absences' ? (
              absences.length === 0 ? <Empty title="Aucun signalement en attente" text="Les nouveaux retards et absences de votre magasin apparaîtront ici." /> :
                absences.map((item) => (
                  <View key={item.id} style={s.card}>
                    <View style={s.cardTop}>
                      <View style={s.typeIcon}><Text style={s.typeIconText}>{item.type === 'late' ? '⏱' : '•'}</Text></View>
                      <View style={s.cardHeading}>
                        <Text style={s.cardTitle}>{item.user ? `${item.user.first_name} ${item.user.last_name}` : 'Collaborateur'}</Text>
                        <Text style={s.cardMeta}>{item.department?.name || item.user?.job_title || 'Équipe du magasin'}</Text>
                      </View>
                      <Text style={s.pendingPill}>À traiter</Text>
                    </View>
                    <Text style={s.summary}>{absenceLabel(item)}</Text>
                    <Text style={s.dateText}>Signalé {formatDate(item.created_at)}</Text>
                    <TextInput
                      value={absenceNotes[item.id] ?? ''}
                      onChangeText={(value) => setAbsenceNotes((notes) => ({ ...notes, [item.id]: value }))}
                      placeholder="Message au collaborateur (facultatif)"
                      placeholderTextColor={colors.muted}
                      accessibilityLabel="Message au collaborateur, facultatif"
                      maxLength={1000}
                      multiline
                      style={s.noteInput}
                    />
                    <Pressable
                      onPress={() => void acknowledge(item)}
                      disabled={busyId === item.id}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busyId === item.id, busy: busyId === item.id }}
                      style={[s.primaryAction, busyId === item.id && s.disabledAction]}
                    >
                      <Text style={s.primaryActionText}>{busyId === item.id ? 'Enregistrement…' : '✓ Pris en compte'}</Text>
                    </Pressable>
                    <Text style={s.privacyHint}>Cette action accuse réception du signalement. Elle ne valide pas un justificatif médical.</Text>
                  </View>
                ))
            ) : (
              swaps.length === 0 ? <Empty title="Aucun échange à valider" text="Un échange apparaîtra ici après l’acceptation d’un collègue." /> :
                swaps.map((swap) => {
                  const confirmDecision = confirming?.id === swap.id ? confirming.decision : null;
                  return (
                    <View key={swap.id} style={s.card}>
                      <View style={s.cardTop}>
                        <View style={[s.typeIcon, s.swapIcon]}><Text style={[s.typeIconText, s.swapIconText]}>⇄</Text></View>
                        <View style={s.cardHeading}>
                          <Text style={s.cardTitle}>{swap.requester?.name || 'Collaborateur'} ⇄ {swap.targetUser?.name || 'Collègue'}</Text>
                          <Text style={s.cardMeta}>Accepté par le collègue · en attente de votre décision</Text>
                        </View>
                      </View>
                      <View style={s.shiftBox}>
                        <Text style={s.shiftTitle}>Créneau initial</Text>
                        <Text style={s.shiftTime}>{swap.requesterShift?.date} · {swap.requesterShift?.startTime?.slice(0, 5)}–{swap.requesterShift?.endTime?.slice(0, 5)}</Text>
                        {swap.targetShift && <>
                          <Text style={[s.shiftTitle, { marginTop: 10 }]}>Créneau proposé</Text>
                          <Text style={s.shiftTime}>{swap.targetShift.date} · {swap.targetShift.startTime.slice(0, 5)}–{swap.targetShift.endTime.slice(0, 5)}</Text>
                        </>}
                      </View>
                      {!!swap.reason && <Text style={s.reason}>Motif : {swap.reason}</Text>}
                      <TextInput
                        value={swapNotes[swap.id] ?? ''}
                        onChangeText={(value) => setSwapNotes((notes) => ({ ...notes, [swap.id]: value }))}
                        placeholder="Commentaire (facultatif)"
                        placeholderTextColor={colors.muted}
                        accessibilityLabel="Commentaire manager facultatif"
                        maxLength={500}
                        multiline
                        style={s.noteInput}
                      />
                      {confirmDecision ? (
                        <View style={s.confirmBox}>
                          <Text style={s.confirmText}>{confirmDecision === 'approved' ? 'Confirmer la validation ? Le planning sera modifié.' : 'Confirmer le refus de cet échange ?'}</Text>
                          <View style={s.confirmActions}>
                            <Pressable onPress={() => setConfirming(null)} accessibilityRole="button" style={s.cancelAction}><Text style={s.cancelText}>Annuler</Text></Pressable>
                            <Pressable onPress={() => void decideSwap(swap, confirmDecision)} disabled={busyId === swap.id} accessibilityRole="button" accessibilityState={{ disabled: busyId === swap.id, busy: busyId === swap.id }} style={[s.primaryAction, s.decisionPrimaryAction, busyId === swap.id && s.disabledAction]}>
                              <Text style={s.primaryActionText}>{busyId === swap.id ? 'Enregistrement…' : 'Confirmer'}</Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : (
                        <View style={s.decisionRow}>
                          <Pressable onPress={() => setConfirming({ id: swap.id, decision: 'approved' })} accessibilityRole="button" style={[s.primaryAction, s.decisionPrimaryAction]}>
                            <Text style={s.primaryActionText}>✓ Valider</Text>
                          </Pressable>
                          <Pressable onPress={() => setConfirming({ id: swap.id, decision: 'rejected' })} accessibilityRole="button" style={s.rejectAction}>
                            <Text style={s.rejectActionText}>Refuser</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return <View style={s.empty}><Text style={s.emptyIcon}>✓</Text><Text style={s.emptyTitle}>{title}</Text><Text style={s.emptyText}>{text}</Text></View>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, backgroundColor: colors.card, borderBottomWidth: 1, borderColor: colors.border },
  closeButton: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  closeText: { color: colors.text, fontSize: 32, lineHeight: 36, marginTop: -4 },
  headerCopy: { flex: 1, marginLeft: 12 },
  title: { color: colors.text, fontSize: 21, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  countBadge: { minWidth: 32, height: 32, borderRadius: 16, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.dangerBg },
  countText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  tab: { flex: 1, minHeight: 44, borderRadius: 13, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: '#fff' },
  content: { padding: 16, paddingBottom: 36, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: colors.muted, marginTop: 12 },
  errorBox: { padding: 14, borderRadius: 14, backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: '#FDA29B' },
  errorText: { color: colors.danger, lineHeight: 20 },
  retry: { color: colors.primary, fontWeight: '800', marginTop: 8 },
  card: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16 },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  typeIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.warningBg, alignItems: 'center', justifyContent: 'center' },
  typeIconText: { color: colors.warning, fontSize: 19, fontWeight: '800' },
  swapIcon: { backgroundColor: colors.infoBg },
  swapIconText: { color: colors.info, fontSize: 24 },
  cardHeading: { flex: 1, marginLeft: 11 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  cardMeta: { color: colors.muted, fontSize: 12, marginTop: 3, lineHeight: 17 },
  pendingPill: { color: colors.warning, backgroundColor: colors.warningBg, fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, overflow: 'hidden' },
  summary: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 14 },
  dateText: { color: colors.muted, fontSize: 12, marginTop: 5 },
  noteInput: { minHeight: 46, maxHeight: 100, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontSize: 14, marginTop: 13, backgroundColor: '#FCFCFD' },
  primaryAction: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, marginTop: 12, backgroundColor: colors.primary },
  decisionPrimaryAction: { flex: 1 },
  primaryActionText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  disabledAction: { opacity: 0.55 },
  privacyHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 9 },
  shiftBox: { backgroundColor: colors.surface, padding: 12, borderRadius: 12, marginTop: 14 },
  shiftTitle: { color: colors.muted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  shiftTime: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 4 },
  reason: { color: colors.muted, fontSize: 13, marginTop: 10, lineHeight: 19 },
  decisionRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
  rejectAction: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 12, backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: '#FECDCA' },
  rejectActionText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
  confirmBox: { marginTop: 12, padding: 12, borderRadius: 13, backgroundColor: colors.infoBg },
  confirmText: { color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 9, marginTop: 8 },
  cancelAction: { minHeight: 42, borderRadius: 11, justifyContent: 'center', paddingHorizontal: 15, marginTop: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  cancelText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  empty: { paddingHorizontal: 22, paddingVertical: 38, alignItems: 'center', backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border },
  emptyIcon: { color: colors.success, fontSize: 32, fontWeight: '800' },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center', marginTop: 9 },
  emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 6 },
});
