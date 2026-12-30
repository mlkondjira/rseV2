import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { EmergencyCategory, EmergencyContact, listEmergencyContacts } from '../api/emergency';
import { Banner, colors, LinkButton } from '../components/ui';

interface Props {
  onClose: () => void;
}

const CATEGORY_NAMES: Record<EmergencyCategory, { label: string; icon: string; color: string }> = {
  sst: { label: 'Secouristes du Travail (SST)', icon: '⛑️', color: colors.success },
  security: { label: 'Sécurité & Évacuation', icon: '🚨', color: colors.danger },
  management: { label: 'Astreinte Direction', icon: '👔', color: colors.primary },
  medical: { label: 'Urgences Médicales', icon: '🏥', color: colors.info },
  maintenance: { label: 'Maintenance & Froid', icon: '🛠️', color: colors.warning },
};

export function EmergencyScreen({ onClose }: Props) {
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');

  async function load(pull = false) {
    pull ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const data = await listEmergencyContacts();
      setContacts(data);
    } catch (e: any) {
      setError(e.message || 'Impossible de charger l’annuaire.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function callNumber(phone: string) {
    const clean = phone.replace(/\s+/g, '');
    const url = `tel:${clean}`;
    Linking.openURL(url).catch(() => {
      Alert.alert('Appel impossible', `Composez manuellement le ${phone}`);
    });
  }

  const ssts = contacts.filter((c) => c.category === 'sst');
  const duties = contacts.filter((c) => c.isDuty);
  const filtered = activeCategory === 'all'
    ? contacts
    : contacts.filter((c) => c.category === activeCategory);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <View style={s.headerTitleBox}>
            <Text style={s.title} accessibilityRole="header">🚨 Urgences & Sécurité</Text>
            <Text style={s.subtitle}>Numéros utiles et secouristes de garde</Text>
          </View>
          <LinkButton title="Fermer" onPress={onClose} />
        </View>

        <ScrollView
          contentContainerStyle={s.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.danger} />}
        >
          {error && <><Banner kind="error" text={error} /><LinkButton title="Réessayer" onPress={() => void load()} /></>}

          {/* Boutons d'urgence vitale 15 / 18 / 17 / 112 */}
          <Text style={s.sectionTitle}>Urgences Vitales (Appel direct)</Text>
          <View style={s.quickGrid}>
            <Pressable onPress={() => callNumber('15')} accessibilityRole="button" accessibilityLabel="Appeler le SAMU au 15" style={({ pressed }) => [s.quickCard, s.quickMedical, pressed && s.quickPressed]}> 
              <Text style={s.quickIcon}>🏥</Text>
              <Text style={s.quickNumber}>15</Text>
              <Text style={s.quickLabel}>SAMU</Text>
            </Pressable>

            <Pressable onPress={() => callNumber('18')} accessibilityRole="button" accessibilityLabel="Appeler les pompiers au 18" style={({ pressed }) => [s.quickCard, s.quickFire, pressed && s.quickPressed]}> 
              <Text style={s.quickIcon}>🚒</Text>
              <Text style={s.quickNumber}>18</Text>
              <Text style={s.quickLabel}>Pompiers</Text>
            </Pressable>

            <Pressable onPress={() => callNumber('17')} accessibilityRole="button" accessibilityLabel="Appeler la police au 17" style={({ pressed }) => [s.quickCard, s.quickPolice, pressed && s.quickPressed]}> 
              <Text style={s.quickIcon}>👮</Text>
              <Text style={s.quickNumber}>17</Text>
              <Text style={s.quickLabel}>Police</Text>
            </Pressable>

            <Pressable onPress={() => callNumber('112')} accessibilityRole="button" accessibilityLabel="Appeler le numéro d’urgence européen 112" style={({ pressed }) => [s.quickCard, s.quickEurope, pressed && s.quickPressed]}> 
              <Text style={s.quickIcon}>🇪🇺</Text>
              <Text style={s.quickNumber}>112</Text>
              <Text style={s.quickLabel}>Europe</Text>
            </Pressable>
          </View>

          {/* Astreinte magasin active */}
          {duties.length > 0 && (
            <View style={s.dutySection}>
              <Text style={s.sectionTitle}>⭐ Référents d'astreinte aujourd'hui</Text>
              {duties.map((d) => (
                <View key={d.id} style={s.dutyCard}>
                  <View style={s.flex}>
                    <Text style={s.dutyTitle}>{d.title}</Text>
                    {d.contactName && <Text style={s.dutyName}>👤 {d.contactName}</Text>}
                    {d.notes && <Text style={s.dutyNotes}>{d.notes}</Text>}
                  </View>
                  <Pressable onPress={() => callNumber(d.phone)} accessibilityRole="button" accessibilityLabel={`Appeler ${d.contactName || d.title}`} style={s.callButton}>
                    <Text style={s.callButtonText}>📞 Appeler</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {/* Filtres de catégorie */}
          <Text style={[s.sectionTitle, { marginTop: 18 }]}>Annuaire du magasin</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterScroll}>
            <Pressable
              onPress={() => setActiveCategory('all')}
              accessibilityRole="radio"
              accessibilityState={{ selected: activeCategory === 'all' }}
              style={[s.filterChip, activeCategory === 'all' && s.filterChipActive]}
            >
              <Text style={[s.filterChipText, activeCategory === 'all' && s.filterChipTextActive]}>Tous</Text>
            </Pressable>
            {Object.entries(CATEGORY_NAMES).map(([key, meta]) => (
              <Pressable
                key={key}
                onPress={() => setActiveCategory(key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: activeCategory === key }}
                style={[s.filterChip, activeCategory === key && s.filterChipActive]}
              >
                <Text style={[s.filterChipText, activeCategory === key && s.filterChipTextActive]}>
                  {meta.icon} {meta.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {loading ? (
            <ActivityIndicator size="large" color={colors.danger} style={{ marginTop: 30 }} />
          ) : filtered.length === 0 ? (
            <View style={s.emptyBox}>
              <Text style={s.emptyEmoji}>📞</Text>
              <Text style={s.emptyTitle}>Aucun numéro dans cette catégorie</Text>
            </View>
          ) : (
            <View style={s.contactsList}>
              {filtered.map((c) => {
                const meta = CATEGORY_NAMES[c.category] || { label: c.category, icon: '📞', color: '#64748B' };

                return (
                  <View key={c.id} style={s.contactCard}>
                    <View style={s.contactHeader}>
                      <Text style={[s.categoryBadge, { color: meta.color }]}>
                        {meta.icon} {meta.label}
                      </Text>
                      {c.isDuty && <Text style={s.dutyBadge}>Astreinte</Text>}
                    </View>

                    <Text style={s.contactTitle}>{c.title}</Text>
                    {c.contactName && <Text style={s.contactPerson}>👤 {c.contactName}</Text>}
                    {c.notes && <Text style={s.contactNotes}>{c.notes}</Text>}

                    <View style={s.contactActionRow}>
                      <Text style={s.phoneText}>{c.phone}</Text>
                      <Pressable onPress={() => callNumber(c.phone)} accessibilityRole="button" accessibilityLabel={`Appeler ${c.contactName || c.title} au ${c.phone}`} style={s.callButtonSmall}>
                        <Text style={s.callButtonTextSmall}>📞 Appeler</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Fiche réflexe sécurité */}
          <View style={s.reflexBox}>
            <Text style={s.reflexTitle}>📋 Fiche réflexe premiers secours</Text>
            <Text style={s.reflexStep}>1. <Text style={s.bold}>Protéger</Text> la zone sans vous mettre en danger.</Text>
            <Text style={s.reflexStep}>2. <Text style={s.bold}>Alerter</Text> immédiatement un secouriste SST ou le 15/18.</Text>
            <Text style={s.reflexStep}>3. <Text style={s.bold}>Secourir</Text> en restant auprès de la victime jusqu'à l'arrivée des secours.</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.card,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  headerTitleBox: { flex: 1 },
  title: { fontSize: 20, fontWeight: '800', color: colors.danger },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  content: { padding: 16, paddingBottom: 40 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: colors.text, marginBottom: 10 },
  quickGrid: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  quickCard: {
    flex: 1, minHeight: 104, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 16, borderWidth: 1.5,
  },
  quickMedical: { backgroundColor: colors.infoBg, borderColor: colors.info },
  quickFire: { backgroundColor: colors.dangerBg, borderColor: colors.danger },
  quickPolice: { backgroundColor: colors.surface, borderColor: colors.border },
  quickEurope: { backgroundColor: colors.successBg, borderColor: colors.success },
  quickPressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  quickIcon: { fontSize: 24, marginBottom: 4 },
  quickNumber: { fontSize: 22, fontWeight: '800', color: colors.text },
  quickLabel: { fontSize: 11, fontWeight: '700', color: colors.muted, marginTop: 2 },
  dutySection: { marginBottom: 18 },
  dutyCard: {
    backgroundColor: colors.warningBg, borderWidth: 1.5, borderColor: '#FEDF89', borderRadius: 16,
    padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  dutyTitle: { fontSize: 15, fontWeight: '800', color: colors.warning },
  dutyName: { fontSize: 13, fontWeight: '600', color: colors.warning, marginTop: 2 },
  dutyNotes: { fontSize: 12, color: colors.warning, marginTop: 2 },
  callButton: {
    backgroundColor: colors.success, minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, justifyContent: 'center',
  },
  callButtonText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  filterScroll: { flexDirection: 'row', gap: 8, paddingBottom: 12 },
  filterChip: {
    minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.border, justifyContent: 'center',
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  filterChipTextActive: { color: '#fff', fontWeight: '700' },
  contactsList: { gap: 10, marginTop: 4 },
  contactCard: {
    backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border,
  },
  contactHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  categoryBadge: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  dutyBadge: { fontSize: 10, fontWeight: '800', color: colors.warning, backgroundColor: colors.warningBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  contactTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  contactPerson: { fontSize: 13, color: colors.text, fontWeight: '600', marginTop: 2 },
  contactNotes: { fontSize: 12, color: colors.muted, marginTop: 4 },
  contactActionRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border,
  },
  phoneText: { fontSize: 15, fontWeight: '800', color: colors.primary },
  callButtonSmall: {
    backgroundColor: colors.success, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6,
  },
  callButtonTextSmall: { color: '#fff', fontWeight: '700', fontSize: 12 },
  reflexBox: {
    backgroundColor: colors.surface, borderRadius: 16, padding: 16, marginTop: 24,
    borderWidth: 1, borderColor: colors.border,
  },
  reflexTitle: { fontSize: 14, fontWeight: '800', color: colors.text, marginBottom: 8 },
  reflexStep: { fontSize: 13, color: colors.text, lineHeight: 20, marginBottom: 4 },
  bold: { fontWeight: '700' },
  emptyBox: { alignItems: 'center', paddingVertical: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 8 },
  emptyTitle: { fontSize: 14, fontWeight: '600', color: colors.muted },
});
