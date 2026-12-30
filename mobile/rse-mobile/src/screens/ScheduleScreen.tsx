import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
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
import {
  deleteSchedule,
  listSchedules,
  Schedule,
  updateSchedule,
} from '../api/schedules';
import {
  acknowledgeShift,
  createShiftSwap,
  listShifts,
  listShiftSwaps,
  peerRespondSwap,
  Shift,
  ShiftSwap,
} from '../api/shifts';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { ScheduleEditor } from '../components/ScheduleEditor';
import { Banner, colors, LinkButton } from '../components/ui';
import { formatBytes } from '../lib/format';
import { readOfflineSchedule, writeOfflineSchedule } from '../lib/offlineScheduleCache';
import { addWeeks, currentMonday, formatWeek, mondayOf, toIso } from '../lib/week';

const open = (url: string | null) => {
  if (url) Linking.openURL(url).catch(() => Alert.alert('Impossible d’ouvrir ce fichier', 'Réessayez plus tard.'));
};

const DAY_LABELS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

export function ScheduleScreen({ initialWeek, onClose }: { initialWeek?: string; onClose: () => void }) {
  const { session } = useAuth();
  const role = session!.user.role;
  const canManage = role === 'hr_admin' || role === 'store_manager';
  const thisWeek = currentMonday();

  const [activeTab, setActiveTab] = useState<'my_shifts' | 'swaps' | 'documents'>('my_shifts');
  const [week, setWeek] = useState(initialWeek ? mondayOf(initialWeek) : thisWeek);
  const [myShifts, setMyShifts] = useState<Shift[]>([]);
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [documents, setDocuments] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  // Modal échange de shift
  const [swapModalShift, setSwapModalShift] = useState<Shift | null>(null);
  const [swapReason, setSwapReason] = useState('');
  const [swapSubmitting, setSwapSubmitting] = useState(false);
  const [respondingSwap, setRespondingSwap] = useState<ShiftSwap | null>(null);
  const [counterShifts, setCounterShifts] = useState<Shift[]>([]);
  const [selectedCounterShiftId, setSelectedCounterShiftId] = useState<string | null>(null);
  const [loadingCounterShifts, setLoadingCounterShifts] = useState(false);
  const [peerResponseBusy, setPeerResponseBusy] = useState(false);

  const [editor, setEditor] = useState<{ schedule?: Schedule } | null>(null);
  const requestId = useRef(0);

  const loadData = useCallback(async (pull = false) => {
    const id = ++requestId.current;
    pull ? setRefreshing(true) : setLoading(true);
    setError(null);
    if (!pull) {
      setMyShifts([]);
      setSwaps([]);
      setDocuments([]);
    }

    try {
      const monday = new Date(week);
      const sunday = new Date(monday);
      sunday.setDate(sunday.getDate() + 6);
      const startDate = monday.toISOString().split('T')[0];
      const endDate = sunday.toISOString().split('T')[0];

      const [shiftsRes, mineRes, openRes, docRes] = await Promise.all([
        listShifts({ startDate, endDate, userId: session!.user.id }),
        listShiftSwaps('mine'),
        session!.user.role === 'employee' ? listShiftSwaps('open') : Promise.resolve([]),
        listSchedules(week),
      ]);

      if (id === requestId.current) {
        setMyShifts(shiftsRes);
        setSwaps(
          [...mineRes, ...openRes].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          ),
        );
        setDocuments(docRes.items);
        setOfflineMode(false);
        setCachedAt(null);
        void writeOfflineSchedule({
          userId: session!.user.id,
          week,
          cachedAt: new Date().toISOString(),
          shifts: shiftsRes,
          // Les liens PDF sont signés temporairement et ne seront pas valides hors ligne.
          documents: docRes.items.map((item) => ({ ...item, file: item.file ? { ...item.file, url: null } : null })),
        });
      }
    } catch (e) {
      if (id === requestId.current) {
        const isNetworkFailure = e instanceof ApiError && (e.code === 'NETWORK' || e.code === 'TIMEOUT');
        const cached = isNetworkFailure ? await readOfflineSchedule() : null;
        if (cached && cached.userId === session!.user.id && cached.week === week) {
          setMyShifts(cached.shifts);
          setDocuments(cached.documents);
          setSwaps([]);
          setOfflineMode(true);
          setCachedAt(cached.cachedAt);
          setError(null);
        } else {
          setOfflineMode(false);
          setCachedAt(null);
          setError(describeError(e).message);
        }
      }
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [week, session]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Valider la prise de connaissance d'un changement d'horaire
  async function handleAcknowledgeShift(shiftId: string) {
    try {
      await acknowledgeShift(shiftId);
      setMyShifts((list) =>
        list.map((s) => (s.id === shiftId ? { ...s, isModified: false } : s))
      );
      Alert.alert('Pris en compte', 'Votre planning a été mis à jour.');
    } catch (e: any) {
      Alert.alert('Erreur', e.message);
    }
  }

  // Soumettre une demande d'échange
  async function submitSwap() {
    if (!swapModalShift) return;
    if (swapModalShift.date < toIso(new Date())) {
      Alert.alert('Créneau passé', 'Une demande de permutation ne peut être créée que pour un jour qui n’est pas encore passé.');
      setSwapModalShift(null);
      return;
    }
    setSwapSubmitting(true);
    try {
      await createShiftSwap({
        requesterShiftId: swapModalShift.id,
        reason: swapReason.trim() || undefined,
      });
      setSwapModalShift(null);
      setSwapReason('');
      Alert.alert('Demande publiée', 'Un collègue de votre rayon pourra proposer l’un de ses créneaux en retour. Les deux employés doivent appartenir au même rayon. Le manager validera ensuite les deux horaires.');
      void loadData();
    } catch (e: any) {
      Alert.alert('Erreur', e.message);
    } finally {
      setSwapSubmitting(false);
    }
  }

  // Répondre à un échange reçu
  async function startPeerAccept(swap: ShiftSwap) {
    // Les demandes ciblées peuvent déjà comporter le créneau retour choisi par le demandeur.
    if (swap.targetShift) {
      await handlePeerResponse(swap, true, swap.targetShift.id);
      return;
    }

    setRespondingSwap(swap);
    setSelectedCounterShiftId(null);
    setCounterShifts([]);
    setLoadingCounterShifts(true);
    try {
      const startDate = mondayOf(swap.requesterShift!.date);
      const end = new Date(`${startDate}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 6);
      const endDate = end.toISOString().slice(0, 10);
      const upcoming = await listShifts({ startDate, endDate, userId: session!.user.id });
      setCounterShifts(upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)));
    } catch (e: any) {
      Alert.alert('Erreur', e.message || 'Impossible de charger vos créneaux à venir.');
      setRespondingSwap(null);
    } finally {
      setLoadingCounterShifts(false);
    }
  }

  async function handlePeerResponse(swap: ShiftSwap, accept: boolean, counterShiftId?: string) {
    if (accept) {
      const counterShift = swap.targetShift ?? counterShifts.find((shift) => shift.id === counterShiftId);
      if (!swap.requesterShift || !counterShift) {
        Alert.alert('Créneaux incomplets', 'Impossible d’afficher les deux créneaux de cette permutation. Actualisez la liste.');
        return;
      }
      Alert.alert(
        'Confirmer la permutation',
        `Semaine du ${mondayOf(swap.requesterShift.date)} au ${(() => { const d = new Date(`${mondayOf(swap.requesterShift!.date)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10); })()}\n\nVous prenez : ${counterShift.date}, ${counterShift.startTime.slice(0, 5)}–${counterShift.endTime.slice(0, 5)}\nVotre collègue prend : ${swap.requesterShift.date}, ${swap.requesterShift.startTime.slice(0, 5)}–${swap.requesterShift.endTime.slice(0, 5)}\n\nLes deux créneaux sont dans la même semaine. Le manager devra encore valider l’échange.`,
        [
          { text: 'Revoir', style: 'cancel' },
          { text: 'Confirmer et transmettre', onPress: () => { void submitPeerResponse(swap, true, counterShift.id); } },
        ]
      );
      return;
    }
    await submitPeerResponse(swap, false);
  }

  async function submitPeerResponse(swap: ShiftSwap, accept: boolean, counterShiftId?: string) {
    setPeerResponseBusy(true);
    try {
      await peerRespondSwap(swap.id, accept, counterShiftId);
      setRespondingSwap(null);
      setSelectedCounterShiftId(null);
      Alert.alert(accept ? 'Proposition transmise ✓' : 'Refusé', accept ? 'Votre créneau et celui de votre collègue sont transmis au manager pour validation.' : 'Vous avez décliné l’échange.');
      void loadData();
    } catch (e: any) {
      Alert.alert('Erreur', e.message);
    } finally {
      setPeerResponseBusy(false);
    }
  }

  // Jours de la semaine
  const weekDays = [];
  const monday = new Date(week);
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    const dateStr = d.toISOString().split('T')[0];
    const shift = myShifts.find((s) => s.date === dateStr);
    weekDays.push({
      dateStr,
      label: DAY_LABELS[i],
      dayNum: d.getDate(),
      month: d.toLocaleDateString('fr-FR', { month: 'short' }),
      shift,
    });
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">Planning terrain</Text>
          {canManage && !offlineMode && <LinkButton title="＋ Document" onPress={() => setEditor({})} />}
          <LinkButton title="Fermer" onPress={onClose} />
        </View>

        {/* Navigation Semaine */}
        <View style={s.weekBar}>
          <Pressable onPress={() => setWeek(addWeeks(week, -1))} accessibilityRole="button" accessibilityLabel="Semaine précédente" style={s.nav}>
            <Text style={s.navText}>‹</Text>
          </Pressable>
          <View style={s.weekLabel}>
            <Text style={s.weekText}>{formatWeek(week)}</Text>
            {week === thisWeek ? (
              <Text style={s.weekSub}>Cette semaine</Text>
            ) : (
              <Pressable onPress={() => setWeek(thisWeek)} hitSlop={8}>
                <Text style={s.weekLink}>Revenir à cette semaine</Text>
              </Pressable>
            )}
          </View>
          <Pressable onPress={() => setWeek(addWeeks(week, 1))} accessibilityRole="button" accessibilityLabel="Semaine suivante" style={s.nav}>
            <Text style={s.navText}>›</Text>
          </Pressable>
        </View>

        {/* Onglets */}
        <View style={s.tabsRow} accessibilityRole="tablist">
          <Pressable
            onPress={() => setActiveTab('my_shifts')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'my_shifts' }}
            style={[s.tabButton, activeTab === 'my_shifts' && s.tabButtonActive]}
          >
            <Text numberOfLines={1} style={[s.tabButtonText, activeTab === 'my_shifts' && s.tabButtonTextActive]}>
              Mes horaires · {myShifts.length}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('swaps')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'swaps' }}
            style={[s.tabButton, activeTab === 'swaps' && s.tabButtonActive]}
          >
            <Text numberOfLines={1} style={[s.tabButtonText, activeTab === 'swaps' && s.tabButtonTextActive]}>
              Échanges · {swaps.length}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('documents')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'documents' }}
            style={[s.tabButton, activeTab === 'documents' && s.tabButtonActive]}
          >
            <Text numberOfLines={1} style={[s.tabButtonText, activeTab === 'documents' && s.tabButtonTextActive]}>
              Documents · {documents.length}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} tintColor={colors.primary} />}
        >
          {offlineMode && <Banner kind="info" text={`Mode hors ligne · planning enregistré le ${cachedAt ? new Date(cachedAt).toLocaleString('fr-FR') : 'dernier accès'}. Les demandes et documents nécessitent une connexion.`} />}
          {error && <Banner kind="error" text={error} />}

          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : activeTab === 'my_shifts' ? (
            /* TAB 1: Mes Horaires journaliers */
            <View style={s.daysList}>
              {weekDays.map((d) => (
                <View key={d.dateStr} style={[s.dayCard, d.shift ? s.dayCardWorked : s.dayCardOff]}>
                  <View style={s.dayHeader}>
                    <View style={s.dayDateBox}>
                      <Text style={s.dayName}>{d.label}</Text>
                      <Text style={s.dayNumber}>{d.dayNum} {d.month}</Text>
                    </View>

                    {d.shift ? (
                      <View style={s.shiftTimesBox}>
                        <Text style={s.shiftHours}>
                          {d.shift.startTime.slice(0, 5)} – {d.shift.endTime.slice(0, 5)}
                        </Text>
                        <Text style={s.shiftBreak}>
                          {d.shift.breakMinutes > 0 ? `Pause: ${d.shift.breakMinutes} min` : 'Sans coupure'}
                        </Text>
                      </View>
                    ) : (
                      <View style={s.restDayBox}>
                        <Text style={s.restDayText}>Repos</Text>
                      </View>
                    )}
                  </View>

                  {d.shift && (
                    <View style={s.shiftDetails}>
                      {d.shift.roleLabel ? (
                        <Text style={s.shiftRole}>🏷️ Poste : {d.shift.roleLabel}</Text>
                      ) : null}

                      {/* Alerte Horaire Modifié */}
                      {!offlineMode && d.shift.isModified && (
                        <View style={s.modifiedAlertBox}>
                          <Text style={s.modifiedAlertText}>⚠️ Vos horaires ont été modifiés par votre responsable</Text>
                          <Pressable
                            onPress={() => handleAcknowledgeShift(d.shift!.id)}
                            style={s.ackShiftButton}
                          >
                            <Text style={s.ackShiftButtonText}>J'ai pris note du changement ✓</Text>
                          </Pressable>
                        </View>
                      )}

                      {!offlineMode && d.shift.date >= toIso(new Date()) && <View style={s.shiftActions}>
                        <Pressable
                          onPress={() => {
                            setSwapModalShift(d.shift!);
                            setSwapReason('');
                          }}
                          style={s.swapButton}
                        >
                          <Text style={s.swapButtonText}>🔄 Proposer un échange de créneau</Text>
                        </Pressable>
                      </View>}
                    </View>
                  )}
                </View>
              ))}
            </View>
          ) : activeTab === 'swaps' ? (
            /* TAB 2: Bourse d'échanges */
            <View>
              {offlineMode ? (
                <View style={s.empty}>
                  <Text style={s.emptyTitle}>Connexion requise</Text>
                  <Text style={s.emptyText}>Reconnectez-vous pour consulter ou traiter les demandes d’échange.</Text>
                </View>
              ) : swaps.length === 0 ? (
                <View style={s.empty}>
                  <Text style={s.emptyTitle}>Aucune demande d'échange en cours</Text>
                  <Text style={s.emptyText}>
                    Pour échanger un horaire avec un collègue, touchez « Proposer un échange » sur l'un de vos créneaux.
                  </Text>
                </View>
              ) : (
                swaps.map((sw) => {
                  const isMine = sw.requester?.id === session!.user.id;
                  const isPendingPeer = sw.status === 'pending_peer' && !isMine;

                  return (
                    <View key={sw.id} style={s.swapCard}>
                      <View style={s.swapCardHeader}>
                        <Text style={s.swapStatusBadge}>
                          {sw.status === 'pending_peer' ? '⏳ En attente collègue' :
                           sw.status === 'pending_manager' ? '⏳ En attente manager' :
                           sw.status === 'approved' ? '✓ Échange validé' : '✕ Refusé'}
                        </Text>
                        <Text style={s.swapDate}>{new Date(sw.createdAt).toLocaleDateString('fr-FR')}</Text>
                      </View>

                      <Text style={s.swapTitle}>
                        {isMine ? 'Votre demande d’échange' : `Proposition de ${sw.requester?.name}`}
                      </Text>

                      <View style={s.swapDetailsBox}>
                        <Text style={s.swapInfoText}>
                          📅 Date : {sw.requesterShift?.date} ({sw.requesterShift?.startTime.slice(0, 5)} - {sw.requesterShift?.endTime.slice(0, 5)})
                        </Text>
                        {sw.targetShift && <Text style={[s.swapInfoText, { marginTop: 6 }]}>
                          🔄 Créneau proposé en retour : {sw.targetShift.date} ({sw.targetShift.startTime.slice(0, 5)} - {sw.targetShift.endTime.slice(0, 5)})
                        </Text>}
                        {sw.reason && <Text style={s.swapReasonText}>Motif : « {sw.reason} »</Text>}
                        {sw.managerComment && (
                          <Text style={s.managerCommentText}>Note manager : {sw.managerComment}</Text>
                        )}
                      </View>

                      {isPendingPeer && (
                        respondingSwap?.id === sw.id ? (
                          <View style={s.counterPicker}>
                            <Text style={s.counterPickerTitle}>Choisissez le créneau que vous proposez en retour</Text>
                            <Text style={s.counterPickerHint}>Sélectionnez un de vos créneaux dans la même semaine que celui de votre collègue.</Text>
                            {loadingCounterShifts ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 18 }} /> :
                              counterShifts.length === 0 ? <Text style={s.noCounterShifts}>Aucun créneau à venir disponible pour cet échange.</Text> :
                                counterShifts.map((shift) => {
                                  const selected = selectedCounterShiftId === shift.id;
                                  return (
                                    <Pressable
                                      key={shift.id}
                                      onPress={() => setSelectedCounterShiftId(shift.id)}
                                      accessibilityRole="button"
                                      accessibilityState={{ selected }}
                                      style={[s.counterShiftOption, selected && s.counterShiftOptionSelected]}
                                    >
                                      <View style={s.flex}>
                                        <Text style={[s.counterShiftDate, selected && s.counterShiftDateSelected]}>{shift.date}</Text>
                                        <Text style={s.counterShiftTime}>{shift.startTime.slice(0, 5)} – {shift.endTime.slice(0, 5)}{shift.roleLabel ? ` · ${shift.roleLabel}` : ''}</Text>
                                      </View>
                                      <Text style={[s.counterShiftRadio, selected && s.counterShiftRadioSelected]}>{selected ? '✓' : '○'}</Text>
                                    </Pressable>
                                  );
                                })}
                            <View style={s.peerActionsRow}>
                              <Pressable onPress={() => setRespondingSwap(null)} disabled={peerResponseBusy} style={s.peerButton}>
                                <Text style={s.peerButtonTextDecline}>Annuler</Text>
                              </Pressable>
                              <Pressable
                                onPress={() => selectedCounterShiftId && void handlePeerResponse(sw, true, selectedCounterShiftId)}
                                disabled={!selectedCounterShiftId || loadingCounterShifts || peerResponseBusy}
                                style={[s.peerButton, s.peerButtonAccept, (!selectedCounterShiftId || peerResponseBusy) && { opacity: 0.55 }]}
                              >
                                {peerResponseBusy ? <ActivityIndicator color="#fff" /> : <Text style={s.peerButtonText}>Proposer ce créneau</Text>}
                              </Pressable>
                            </View>
                          </View>
                        ) : (
                          <View style={s.peerActionsRow}>
                            <Pressable
                              onPress={() => void startPeerAccept(sw)}
                              style={[s.peerButton, s.peerButtonAccept]}
                              disabled={peerResponseBusy}
                            >
                              <Text style={s.peerButtonText}>{sw.targetShift ? '✓ Confirmer ma participation' : 'Choisir mon créneau en retour'}</Text>
                            </Pressable>
                            <Pressable
                              onPress={() => void handlePeerResponse(sw, false)}
                              style={[s.peerButton, s.peerButtonDecline]}
                              disabled={peerResponseBusy}
                            >
                              <Text style={s.peerButtonTextDecline}>✕ Refuser</Text>
                            </Pressable>
                          </View>
                        )
                      )}
                    </View>
                  );
                })
              )}
            </View>
          ) : (
            /* TAB 3: Documents */
            <View>
              {documents.length === 0 ? (
                <View style={s.empty}>
                  <Text style={s.emptyTitle}>Aucun planning global publié</Text>
                  <Text style={s.emptyText}>Votre responsable n'a pas encore joint de document PDF.</Text>
                </View>
              ) : (
                documents.map((it) => (
                  <View key={it.id} style={s.card}>
                    <View style={s.cardHead}>
                      <View style={s.flex}>
                        <Text style={s.team}>{it.teamName ?? 'Tout le magasin'}</Text>
                        {canManage && !!it.storeName && <Text style={s.store}>{it.storeName}</Text>}
                      </View>
                    </View>

                    {!!it.notes && <Text style={s.notes}>{it.notes}</Text>}

                    {!!it.file && (
                      <Pressable disabled={offlineMode || !it.file.url} onPress={() => open(it.file!.url)} style={[s.fileBox, (offlineMode || !it.file.url) && { opacity: 0.7 }]}>
                        <Text style={s.fileTitle}>📄 Afficher le planning d'équipe ({formatBytes(it.file.sizeBytes)})</Text>
                        <Text style={s.fileLink}>{offlineMode || !it.file.url ? 'Indisponible hors ligne' : 'Ouvrir'}</Text>
                      </Pressable>
                    )}
                  </View>
                ))
              )}
            </View>
          )}
        </ScrollView>

        {/* Modal Proposition d'échange */}
        {swapModalShift && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setSwapModalShift(null)}>
            <View style={s.modalOverlay}>
              <View style={s.modalCard}>
                <Text style={s.modalTitle}>Échanger ce shift</Text>
                <Text style={s.modalSubtitle}>
                  Créneau : {swapModalShift.date} ({swapModalShift.startTime.slice(0, 5)} - {swapModalShift.endTime.slice(0, 5)})
                </Text>
                <Text style={s.modalSubtitle}>La permutation est réservée à un collègue du même rayon.</Text>

                <Text style={s.inputLabel}>Motif ou message pour vos collègues :</Text>
                <TextInput
                  style={s.modalInput}
                  placeholder="Ex : Rendez-vous médical imprévu, cherche remplaçant..."
                  placeholderTextColor={colors.muted}
                  value={swapReason}
                  onChangeText={setSwapReason}
                  multiline
                  numberOfLines={3}
                  maxLength={500}
                />

                <View style={s.modalActions}>
                  <Pressable
                    onPress={() => setSwapModalShift(null)}
                    style={s.modalCancelBtn}
                    disabled={swapSubmitting}
                  >
                    <Text style={s.modalCancelText}>Annuler</Text>
                  </Pressable>

                  <Pressable
                    onPress={submitSwap}
                    style={s.modalSubmitBtn}
                    disabled={swapSubmitting}
                  >
                    {swapSubmitting ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={s.modalSubmitText}>Publier la demande</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            </View>
          </Modal>
        )}

        {editor && (
          <ScheduleEditor
            schedule={editor.schedule}
            week={week}
            onClose={() => setEditor(null)}
            onSaved={() => {
              setEditor(null);
              void loadData();
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.card,
    borderBottomWidth: 1, borderBottomColor: '#E2E8F0',
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  weekBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#E2E8F0',
  },
  nav: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  navText: { fontSize: 24, fontWeight: '700', color: colors.primary },
  weekLabel: { flex: 1, alignItems: 'center' },
  weekText: { fontSize: 15, fontWeight: '700', color: colors.text },
  weekSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  weekLink: { fontSize: 12, color: colors.primary, fontWeight: '700', marginTop: 2, paddingVertical: 4 },
  tabsRow: {
    flexDirection: 'row', backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: '#E2E8F0', gap: 6,
  },
  tabButton: {
    flex: 1, minHeight: 44, minWidth: 0, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 10,
  },
  tabButtonActive: { backgroundColor: colors.infoBg },
  tabButtonText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  tabButtonTextActive: { color: colors.primary, fontWeight: '700' },
  content: { padding: 16, paddingBottom: 40 },
  daysList: { gap: 10 },
  dayCard: {
    backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0',
  },
  dayCardWorked: { borderLeftWidth: 5, borderLeftColor: colors.primary },
  dayCardOff: { opacity: 0.8 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dayDateBox: {},
  dayName: { fontSize: 15, fontWeight: '800', color: colors.text },
  dayNumber: { fontSize: 12, color: colors.muted, marginTop: 1 },
  shiftTimesBox: { alignItems: 'flex-end' },
  shiftHours: { fontSize: 16, fontWeight: '800', color: colors.primary },
  shiftBreak: { fontSize: 11, color: colors.muted, marginTop: 1 },
  restDayBox: { backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  restDayText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  shiftDetails: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  shiftRole: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  modifiedAlertBox: {
    backgroundColor: colors.warningBg, borderWidth: 1, borderColor: '#FEDF89', borderRadius: 8, padding: 10, marginBottom: 8,
  },
  modifiedAlertText: { fontSize: 12, fontWeight: '700', color: colors.warning, marginBottom: 6 },
  ackShiftButton: {
    backgroundColor: colors.warning, minHeight: 44, paddingVertical: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
  },
  ackShiftButtonText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  shiftActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
  swapButton: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: '#F1F5F9' },
  swapButtonText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  swapCard: {
    backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#E2E8F0',
  },
  swapCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  swapStatusBadge: {
    fontSize: 11, fontWeight: '700', color: colors.warning, backgroundColor: colors.warningBg,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6,
  },
  swapDate: { fontSize: 12, color: colors.muted },
  swapTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  swapDetailsBox: { backgroundColor: '#F8FAFC', borderRadius: 8, padding: 10, marginVertical: 8 },
  swapInfoText: { fontSize: 13, fontWeight: '600', color: colors.text },
  swapReasonText: { fontSize: 12, color: colors.muted, fontStyle: 'italic', marginTop: 4 },
  managerCommentText: { fontSize: 12, color: colors.primary, marginTop: 4, fontWeight: '600' },
  peerActionsRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  peerButton: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  peerButtonAccept: { backgroundColor: colors.success },
  peerButtonDecline: { backgroundColor: '#F1F5F9' },
  peerButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  peerButtonTextDecline: { color: '#EF4444', fontSize: 13, fontWeight: '700' },
  counterPicker: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  counterPickerTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  counterPickerHint: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 8 },
  noCounterShifts: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingVertical: 12 },
  counterShiftOption: { flexDirection: 'row', alignItems: 'center', padding: 10, minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.card, marginTop: 7 },
  counterShiftOptionSelected: { borderColor: colors.primary, backgroundColor: colors.infoBg },
  counterShiftDate: { color: colors.text, fontSize: 13, fontWeight: '800' },
  counterShiftDateSelected: { color: colors.primary },
  counterShiftTime: { color: colors.muted, fontSize: 12, marginTop: 3 },
  counterShiftRadio: { color: colors.muted, fontSize: 18, marginLeft: 10 },
  counterShiftRadioSelected: { color: colors.primary, fontWeight: '900' },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  team: { fontSize: 16, fontWeight: '800', color: colors.text },
  store: { fontSize: 13, color: colors.muted },
  notes: { fontSize: 14, color: colors.text, marginTop: 8, lineHeight: 20 },
  fileBox: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: colors.infoBg, borderRadius: 8, padding: 12, marginTop: 10,
  },
  fileTitle: { fontSize: 13, fontWeight: '600', color: colors.primary, flex: 1 },
  fileLink: { fontSize: 13, fontWeight: '700', color: colors.primary, marginLeft: 8 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.text, textAlign: 'center' },
  emptyText: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#fff', borderRadius: 16, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  modalSubtitle: { fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: 14 },
  inputLabel: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 6 },
  modalInput: {
    backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10,
    padding: 12, fontSize: 14, color: colors.text, textAlignVertical: 'top', minHeight: 80,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  modalCancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#F1F5F9', alignItems: 'center' },
  modalCancelText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  modalSubmitBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: colors.primary, alignItems: 'center' },
  modalSubmitText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
