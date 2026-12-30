import React, { useMemo, useRef, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import type { FeedScope } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { FeedList } from '../components/FeedList';
import { PushBanner } from '../components/PushBanner';
import { ScopeTabs, TabDef } from '../components/ScopeTabs';
import { colors, LinkButton } from '../components/ui';
import { useReadReceipts } from '../feed/useReadReceipts';
import { usePush } from '../push/usePush';
import { useRealtime } from '../realtime/useRealtime';
import { PublishScreen } from './PublishScreen';
import { ScheduleScreen } from './ScheduleScreen';

type Counters = Record<FeedScope, number>;
const zero = (): Counters => ({ company: 0, store: 0, team: 0 });

export function FeedScreen() {
  const { session, signOut } = useAuth();
  const user = session!.user;
  const receipts = useReadReceipts();

  // Onglets selon l'affectation : pas d'onglet "Magasin" pour quelqu'un sans magasin, etc.
  const tabs = useMemo<TabDef[]>(() => {
    const t: TabDef[] = [{ key: 'company', label: 'Général' }];
    if (user.storeId || user.role === 'hr_admin') t.push({ key: 'store', label: 'Magasin' });
    if (user.departmentId || user.role === 'hr_admin' || user.role === 'store_manager') t.push({ key: 'team', label: 'Rayon' });
    return t;
  }, [user.storeId, user.departmentId, user.role]);

  const [active, setActive] = useState<FeedScope>('company');
  const activeRef = useRef(active);
  activeRef.current = active;
  // Un onglet n'est chargé qu'à sa première visite, puis reste monté (pas de rechargement en revenant)
  const [visited, setVisited] = useState<Set<FeedScope>>(new Set(['company']));
  const visitedRef = useRef(visited);
  visitedRef.current = visited;
  // Compteur par onglet : l'incrémenter déclenche un rafraîchissement de CET onglet uniquement
  const [signals, setSignals] = useState<Counters>(zero());
  // Nouvelles publications annoncées en temps réel et pas encore affichées (par onglet)
  const [pending, setPending] = useState<Counters>(zero());
  const [publishing, setPublishing] = useState(false);
  // Planning : null = fermé ; sinon la semaine à afficher ('' = semaine en cours)
  const [scheduleWeek, setScheduleWeek] = useState<string | null>(null);

  function select(key: FeedScope) {
    setActive(key);
    setVisited((v) => (v.has(key) ? v : new Set(v).add(key)));
  }
  const refresh = (key: FeedScope) => setSignals((s) => ({ ...s, [key]: s[key] + 1 }));

  function onPublished(scope: FeedScope) {
    setPublishing(false);
    select(scope); // on affiche l'onglet où la publication vient d'être créée
    refresh(scope);
  }

  // Appui sur une notification (ou "Voir" sur la bannière) : ouvre l'onglet concerné et le rafraîchit
  function openFromPush(scope?: string) {
    const key = (tabs.find((t) => t.key === scope)?.key ?? 'company') as FeedScope;
    select(key);
    refresh(key);
  }
  const push = usePush(openFromPush, (weekStart) => setScheduleWeek(weekStart ?? ''));

  useRealtime({
    // Un onglet jamais ouvert se chargera à jour à sa première visite : inutile de le signaler
    onNewPost: (scope) => {
      if (visitedRef.current.has(scope)) setPending((p) => ({ ...p, [scope]: p[scope] + 1 }));
    },
    onResume: () => refresh(activeRef.current),
    // Accès retiré (offboarding, mot de passe réinitialisé) : déconnexion immédiate, sans attendre le prochain appel API
    onRevoked: (reason) => signOut(
      reason === 'password_reset'
        ? 'Votre mot de passe a été réinitialisé. Reconnectez-vous avec le nouveau mot de passe.'
        : 'Votre accès a été désactivé. Contactez vos RH.',
      { remote: false },
    ),
  });

  const canPublish = user.role === 'hr_admin' || user.role === 'store_manager';

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.header}>
        <View style={s.flex}>
          <Text style={s.title} accessibilityRole="header">Actualités</Text>
          <Text style={s.subtitle}>Bonjour {user.firstName}</Text>
        </View>
        <LinkButton title="Planning" onPress={() => setScheduleWeek("")} />
        <LinkButton title="Déconnexion" onPress={() => signOut()} />
      </View>

      {push.banner && <PushBanner message={push.banner} onOpen={push.openBanner} onDismiss={push.dismiss} />}
      {tabs.length > 1 && <ScopeTabs tabs={tabs} active={active} onChange={select} badges={pending} />}

      <View style={s.flex}>
        {tabs.filter((t) => visited.has(t.key)).map((t) => (
          <View key={t.key} style={[StyleSheet.absoluteFill, t.key !== active && s.hidden]}>
            <FeedList
              scope={t.key}
              canSeeStats={canPublish}
              receipts={receipts}
              refreshSignal={signals[t.key]}
              newCount={pending[t.key]}
              onShowNew={() => refresh(t.key)}
              onRefreshed={() => setPending((p) => (p[t.key] === 0 ? p : { ...p, [t.key]: 0 }))}
            />
          </View>
        ))}
      </View>

      {canPublish && (
        <Pressable onPress={() => setPublishing(true)} accessibilityRole="button" accessibilityLabel="Nouvelle publication" style={s.fab}>
          <Text style={s.fabText}>＋ Publier</Text>
        </Pressable>
      )}
      {publishing && <PublishScreen onClose={() => setPublishing(false)} onPublished={onPublished} />}
      {scheduleWeek !== null && <ScheduleScreen initialWeek={scheduleWeek || undefined} onClose={() => setScheduleWeek(null)} />}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 2 },
  hidden: { display: 'none' },
  fab: {
    position: 'absolute', right: 16, bottom: 24, minHeight: 56, paddingHorizontal: 22, borderRadius: 28,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: '#fff', fontSize: 17, fontWeight: '800' },
});
