import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AbsenceItem,
  AbsenceType,
  getMyAbsences,
  reportAbsence,
} from '../api/absences';
import { colors, PrimaryButton } from '../components/ui';

interface Props {
  onClose: () => void;
}

const TYPE_OPTIONS: Array<{
  type: AbsenceType;
  icon: string;
  label: string;
  desc: string;
}> = [
  { type: 'late', icon: '⏱️', label: 'J’ai du retard', desc: 'Prévenir de votre heure d’arrivée' },
  { type: 'illness', icon: '🤒', label: 'Maladie / Santé', desc: 'Arrêt maladie ou indisposition' },
  { type: 'transport', icon: '🚆', label: 'Transport / Trafic', desc: 'Panne, grève, embouteillage' },
  { type: 'family_emergency', icon: '🏠', label: 'Urgence familiale', desc: 'Imprévu familial urgent' },
  { type: 'other', icon: '⚠️', label: 'Autre motif', desc: 'Tout autre motif d’absence' },
];

const DELAY_PRESETS = [15, 30, 45, 60, 90, 120];

export function ReportAbsenceScreen({ onClose }: Props) {
  const [tab, setTab] = useState<'form' | 'history'>('form');
  const [selectedType, setSelectedType] = useState<AbsenceType>('late');
  const [delayMinutes, setDelayMinutes] = useState<number>(30);
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [success, setSuccess] = useState<boolean>(false);

  // Historique des signalements
  const [history, setHistory] = useState<AbsenceItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  useEffect(() => {
    if (tab === 'history') {
      loadHistory();
    }
  }, [tab]);

  async function loadHistory() {
    setLoadingHistory(true);
    try {
      const res = await getMyAbsences();
      setHistory(res.items || []);
    } catch (e: any) {
      console.warn('Erreur chargement historique absences:', e);
    } finally {
      setLoadingHistory(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    try {
      await reportAbsence({
        type: selectedType,
        estimatedDelayMinutes: selectedType === 'late' ? delayMinutes : null,
        reason: reason.trim() || null,
      });
      setSuccess(true);
    } catch (err: any) {
      Alert.alert('Erreur', err.message || 'Impossible d’envoyer le signalement.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        {/* Header */}
        <View style={s.header}>
          <Pressable onPress={onClose} style={s.closeBtn} accessibilityRole="button" accessibilityLabel="Fermer le signalement">
            <Text style={s.closeText}>✕</Text>
          </Pressable>
          <Text style={s.headerTitle}>Signaler un imprévu</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Navigation Tabs */}
        <View style={s.tabsRow} accessibilityRole="tablist">
          <Pressable
            style={[s.tabBtn, tab === 'form' && s.tabBtnActive]}
            onPress={() => { setTab('form'); setSuccess(false); }}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'form' }}
          >
            <Text style={[s.tabText, tab === 'form' && s.tabTextActive]}>Déclarer</Text>
          </Pressable>
          <Pressable
            style={[s.tabBtn, tab === 'history' && s.tabBtnActive]}
            onPress={() => setTab('history')}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'history' }}
          >
            <Text style={[s.tabText, tab === 'history' && s.tabTextActive]}>Mes signalements</Text>
          </Pressable>
        </View>

        {tab === 'history' ? (
          <ScrollView contentContainerStyle={s.content}>
            {loadingHistory ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
            ) : history.length === 0 ? (
              <View style={s.emptyBox}>
                <Text style={s.emptyEmoji}>📋</Text>
                <Text style={s.emptyTitle}>Aucun signalement</Text>
                <Text style={s.emptyText}>Vous n’avez déclaré aucun retard ou absence récente.</Text>
              </View>
            ) : (
              history.map((item) => (
                <View key={item.id} style={s.historyCard}>
                  <View style={s.historyHeader}>
                    <Text style={s.historyType}>
                      {item.type === 'late' ? `⏱️ Retard (+${item.estimated_delay_minutes || 30} min)` :
                       item.type === 'illness' ? '🤒 Maladie' :
                       item.type === 'transport' ? '🚆 Transport' :
                       item.type === 'family_emergency' ? '🏠 Urgence familiale' : '⚠️ Imprévu'}
                    </Text>
                    <View style={[
                      s.statusBadge,
                      item.status === 'acknowledged' ? s.badgeSuccess :
                      item.status === 'justified' ? s.badgeJustified : s.badgePending
                    ]}>
                      <Text style={[
                        s.statusText,
                        item.status === 'acknowledged' ? s.statusTextSuccess :
                        item.status === 'justified' ? s.statusTextJustified : s.statusTextPending
                      ]}>
                        {item.status === 'acknowledged' ? '✓ Vu par le responsable' :
                         item.status === 'justified' ? '✓ Justifié' :
                         item.status === 'rejected' ? 'Refusé' : '● Transmis'}
                      </Text>
                    </View>
                  </View>

                  <Text style={s.historyDate}>
                    Signalé le {new Date(item.created_at).toLocaleString('fr-FR', {
                      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                    })}
                  </Text>

                  {item.reason ? (
                    <Text style={s.historyReason}>« {item.reason} »</Text>
                  ) : null}

                  {item.manager_note ? (
                    <View style={s.managerNoteBox}>
                      <Text style={s.managerNoteTitle}>Réponse du responsable :</Text>
                      <Text style={s.managerNoteText}>{item.manager_note}</Text>
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </ScrollView>
        ) : success ? (
          <View style={s.successContainer}>
            <Text style={s.successEmoji}>✅</Text>
            <Text style={s.successTitle}>Signalement transmis !</Text>
            <Text style={s.successMessage}>
              Votre responsable de magasin et les RH ont été notifiés instantanément.
            </Text>
            <View style={{ marginTop: 24, width: '100%', maxWidth: 300, gap: 12 }}>
              <PrimaryButton title="Voir mes signalements" onPress={() => { setSuccess(false); setTab('history'); }} />
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                style={{ padding: 14, borderRadius: 10, alignItems: 'center', backgroundColor: '#F1F5F9' }}
              >
                <Text style={{ fontWeight: '700', color: colors.text }}>Fermer</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={s.sectionHeader}>1. Quel est le motif de votre imprévu ?</Text>

            <View style={s.optionsList}>
              {TYPE_OPTIONS.map((opt) => {
                const isSelected = selectedType === opt.type;
                return (
                  <Pressable
                    key={opt.type}
                    onPress={() => setSelectedType(opt.type)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${opt.label}. ${opt.desc}`}
                    style={[s.optionCard, isSelected && s.optionCardSelected]}
                  >
                    <Text style={s.optionIcon}>{opt.icon}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.optionLabel, isSelected && s.optionLabelSelected]}>{opt.label}</Text>
                      <Text style={s.optionDesc}>{opt.desc}</Text>
                    </View>
                    <View style={[s.radioCircle, isSelected && s.radioCircleSelected]}>
                      {isSelected && <View style={s.radioDot} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* Si c'est un retard : choix de la durée */}
            {selectedType === 'late' && (
              <View style={s.delaySection}>
                <Text style={s.sectionHeader}>2. Retard estimé :</Text>
                <View style={s.presetsGrid}>
                  {DELAY_PRESETS.map((mins) => {
                    const isPicked = delayMinutes === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => setDelayMinutes(mins)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: isPicked }}
                        accessibilityLabel={`Retard estimé : ${mins} minutes`}
                        style={[s.presetBtn, isPicked && s.presetBtnPicked]}
                      >
                        <Text style={[s.presetText, isPicked && s.presetTextPicked]}>
                          +{mins >= 60 ? `${mins / 60} h` : `${mins} min`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Commentaire optionnel */}
            <View style={{ marginTop: 20 }}>
              <Text style={s.sectionHeader}>3. Précision ou message (optionnel) :</Text>
              <TextInput
                style={s.textInput}
                accessibilityLabel="Précision ou message, facultatif"
                placeholder="Ex: Problème de bus ligne 4, je fais au plus vite..."
                placeholderTextColor={colors.muted}
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={3}
              />
            </View>

            {/* Bouton d'action */}
            <View style={{ marginTop: 28, marginBottom: 40 }}>
              <PrimaryButton
                title={submitting ? 'Transmission en cours…' : 'Transmettre à mon responsable'}
                disabled={submitting}
                loading={submitting}
                onPress={handleSubmit}
              />
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { fontSize: 18, fontWeight: '700', color: colors.text },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  tabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: colors.card,
    paddingHorizontal: 12,
  },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: {
    borderBottomColor: colors.primary,
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.muted,
  },
  tabTextActive: {
    color: colors.primary,
    fontWeight: '800',
  },
  content: {
    padding: 16,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  optionsList: {
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.border,
    gap: 14,
  },
  optionCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.infoBg,
  },
  optionIcon: { fontSize: 28 },
  optionLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
  optionLabelSelected: { color: colors.primary },
  optionDesc: { fontSize: 12, color: colors.muted, marginTop: 2 },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: { borderColor: colors.primary },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  delaySection: {
    marginTop: 20,
  },
  presetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetBtn: {
    flexGrow: 1,
    minWidth: '28%',
    minHeight: 48,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetBtnPicked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetText: { fontSize: 14, fontWeight: '700', color: colors.text },
  presetTextPicked: { color: '#fff' },
  textInput: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    fontSize: 14,
    color: colors.text,
    textAlignVertical: 'top',
    minHeight: 70,
  },
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  successEmoji: { fontSize: 64, marginBottom: 16 },
  successTitle: { fontSize: 22, fontWeight: '800', color: colors.text, textAlign: 'center' },
  successMessage: {
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyEmoji: { fontSize: 44, marginBottom: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  emptyText: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 4 },
  historyCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyType: { fontSize: 15, fontWeight: '700', color: colors.text },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: { fontSize: 11, fontWeight: '700' },
  badgePending: { backgroundColor: colors.warningBg },
  statusTextPending: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  badgeSuccess: { backgroundColor: colors.infoBg },
  statusTextSuccess: { color: colors.info, fontSize: 11, fontWeight: '700' },
  badgeJustified: { backgroundColor: colors.successBg },
  statusTextJustified: { color: colors.success, fontSize: 11, fontWeight: '700' },
  historyDate: { fontSize: 12, color: colors.muted, marginTop: 4 },
  historyReason: { fontSize: 13, color: colors.text, marginTop: 8, fontStyle: 'italic' },
  managerNoteBox: {
    marginTop: 10,
    padding: 8,
    backgroundColor: '#f8fafc',
    borderRadius: 6,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
  },
  managerNoteTitle: { fontSize: 11, fontWeight: '700', color: colors.primary },
  managerNoteText: { fontSize: 12, color: '#334155', marginTop: 2 },
});
