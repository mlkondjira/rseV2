import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Modal, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import type { FeedScope } from '../api/posts';
import { getPendingTeamAbsences } from '../api/absences';
import { listShiftSwaps } from '../api/shifts';
import { useAuth } from '../auth/AuthContext';
import { FeedList } from '../components/FeedList';
import { PushBanner } from '../components/PushBanner';
import { ScopeTabs, TabDef } from '../components/ScopeTabs';
import { colors } from '../components/ui';
import { useReadReceipts } from '../feed/useReadReceipts';
import { useAndroidBack, useWebHashSync } from '../lib/navigation';
import { usePush } from '../push/usePush';
import { useRealtime } from '../realtime/useRealtime';
import { PublishScreen } from './PublishScreen';
import { ScheduleScreen } from './ScheduleScreen';
import { ReportAbsenceScreen } from './ReportAbsenceScreen';
import { EmergencyScreen } from './EmergencyScreen';
import { ManagerInboxScreen } from './ManagerInboxScreen';
import { ChangePasswordScreen } from './ChangePasswordScreen';

type Counters = Record<FeedScope, number>;
const zero = (): Counters => ({ company: 0, store: 0, team: 0 });

export function FeedScreen() {
  const { session, signOut } = useAuth();
  const user = session!.user;
  const receipts = useReadReceipts();
  const [accountOpen, setAccountOpen] = useState(false);
  const [passwordChangeOpen, setPasswordChangeOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setAccountOpen(false);
    setConfirmSignOut(false);
    await signOut();
  }

  async function openNotificationSettings() {
    setAccountOpen(false);
    try {
      await Linking.openSettings();
    } catch {
      Alert.alert('Paramètres indisponibles', 'Ouvrez les réglages de votre téléphone pour gérer les notifications de l’application.');
    }
  }

  function showAppHelp() {
    Alert.alert(
      'Aide et informations',
      `Pour obtenir de l’aide ou exercer une demande liée à vos données, contactez votre responsable RH.\n\nVersion de l’application : ${Constants.expoConfig?.version ?? 'indisponible'}.`,
    );
  }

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
  // Signalement d'imprévu / retard
  const [reportingAbsence, setReportingAbsence] = useState(false);
  // Annuaire d'urgence & SST
  const [showingEmergency, setShowingEmergency] = useState(false);
  const [managerInboxOpen, setManagerInboxOpen] = useState(false);
  const [pendingTaskCount, setPendingTaskCount] = useState(0);

  const refreshManagerTaskCount = useCallback(async () => {
    if (user.role !== 'store_manager') return;
    try {
      const [absenceResult, swaps] = await Promise.all([getPendingTeamAbsences(), listShiftSwaps('managed')]);
      setPendingTaskCount((absenceResult.items?.length ?? 0) + swaps.filter((swap) => swap.status === 'pending_manager').length);
    } catch (e) {
      console.warn('Impossible d’actualiser les demandes manager:', e);
    }
  }, [user.role]);

  useEffect(() => { void refreshManagerTaskCount(); }, [refreshManagerTaskCount]);

  function openOperationalNotification(type: string, status?: string) {
    if (user.role === 'store_manager' && (type === 'absence' || status === 'pending_manager')) {
      setManagerInboxOpen(true);
    } else if (type === 'shift_swap') {
      setScheduleWeek('');
    }
  }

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
  const push = usePush(openFromPush, (weekStart) => setScheduleWeek(weekStart ?? ''), openOperationalNotification);

  useRealtime({
    // Un onglet jamais ouvert se chargera à jour à sa première visite : inutile de le signaler
    onNewPost: (scope) => {
      if (visitedRef.current.has(scope)) setPending((p) => ({ ...p, [scope]: p[scope] + 1 }));
    },
    onResume: () => refresh(activeRef.current),
    onNewAbsence: () => {
      if (user.role === 'store_manager') {
        void refreshManagerTaskCount();
        Alert.alert('Nouveau signalement', 'Un collaborateur de votre magasin a signalé un retard ou un imprévu.', [
          { text: 'Plus tard', style: 'cancel' },
          { text: 'Voir les demandes', onPress: () => setManagerInboxOpen(true) },
        ]);
      } else if (user.role === 'hr_admin') {
        Alert.alert('Nouveau signalement', 'Un collaborateur a signalé un imprévu. Consultez le portail RH pour son suivi.');
      }
    },
    onShiftSwapNew: (status) => {
      if (status === 'pending_peer' && user.role === 'employee') {
        Alert.alert('Créneau à échanger', 'Un collègue de votre magasin propose un échange.', [
          { text: 'Plus tard', style: 'cancel' },
          { text: 'Voir les échanges', onPress: () => setScheduleWeek('') },
        ]);
      } else if (status === 'pending_manager' && user.role === 'store_manager') {
        void refreshManagerTaskCount();
        Alert.alert('Échange à valider', 'Un collègue a accepté une proposition. Vérifiez les créneaux puis prenez votre décision.', [
          { text: 'Plus tard', style: 'cancel' },
          { text: 'Traiter', onPress: () => setManagerInboxOpen(true) },
        ]);
      } else if (status === 'pending_manager' && user.role === 'hr_admin') {
        Alert.alert('Échange à valider', 'Un échange attend le manager du magasin.');
      }
    },
    onShiftSwapUpdated: (status) => {
      if (user.role === 'store_manager') void refreshManagerTaskCount();
      const message = status === 'pending_manager'
        ? 'La demande a été acceptée par un collègue et attend maintenant la validation du manager.'
        : status === 'approved'
          ? 'Votre échange de créneau a été validé.'
          : status === 'rejected'
            ? 'Votre proposition d’échange a été refusée.'
            : null;
      if (message) Alert.alert('Mise à jour de votre demande', message);
    },
    // Accès retiré (offboarding, mot de passe réinitialisé) : déconnexion immédiate, sans attendre le prochain appel API
    onRevoked: (reason) => signOut(
      reason === 'password_reset'
        ? 'Votre mot de passe a été réinitialisé. Reconnectez-vous avec le nouveau mot de passe.'
        : 'Votre accès a été désactivé. Contactez vos RH.',
      { remote: false },
    ),
  });

  const canPublish = user.role === 'hr_admin' || user.role === 'store_manager';

  const activeOverlay = passwordChangeOpen
    ? 'password'
    : accountOpen
      ? 'account'
      : publishing
        ? 'publish'
        : scheduleWeek !== null
          ? 'schedule'
          : reportingAbsence
            ? 'absence'
            : showingEmergency
              ? 'emergency'
              : managerInboxOpen
                ? 'inbox'
                : null;

  const closeTopOverlay = useCallback(() => {
    if (passwordChangeOpen) setPasswordChangeOpen(false);
    else if (accountOpen) {
      setAccountOpen(false);
      setConfirmSignOut(false);
    } else if (publishing) setPublishing(false);
    else if (scheduleWeek !== null) setScheduleWeek(null);
    else if (reportingAbsence) setReportingAbsence(false);
    else if (showingEmergency) setShowingEmergency(false);
    else if (managerInboxOpen) {
      setManagerInboxOpen(false);
      void refreshManagerTaskCount();
    }
  }, [passwordChangeOpen, accountOpen, publishing, scheduleWeek, reportingAbsence, showingEmergency, managerInboxOpen, refreshManagerTaskCount]);

  useAndroidBack(activeOverlay !== null, closeTopOverlay);

  const handleWebRouteChange = useCallback((route: string | null) => {
    setPasswordChangeOpen(route === 'password');
    setAccountOpen(route === 'account');
    setPublishing(route === 'publish' && canPublish);
    setScheduleWeek(route === 'schedule' ? '' : null);
    setReportingAbsence(route === 'absence');
    setShowingEmergency(route === 'emergency');
    setManagerInboxOpen(route === 'inbox' && user.role === 'store_manager');
  }, [canPublish, user.role]);

  useWebHashSync(activeOverlay, handleWebRouteChange);

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.header}>
        <View style={s.headerTop}>
          <View style={s.brandMark}><Text style={s.brandLetter}>r</Text></View>
          <Text style={s.brandName}>ÉQUIPE</Text>
          <View style={s.flex} />
          <Pressable onPress={() => { setConfirmSignOut(false); setAccountOpen(true); }} accessibilityRole="button" accessibilityLabel="Ouvrir le menu du compte" style={s.accountButton}>
            <Text style={s.accountInitials}>{`${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() || '•'}</Text>
          </Pressable>
        </View>
        <Text style={s.title} accessibilityRole="header">Bonjour{user.firstName ? `, ${user.firstName}` : ''} 👋</Text>
        <Text style={s.subtitle}>Les informations utiles de votre équipe, au même endroit.</Text>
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

      <View style={s.actionDock} accessibilityLabel="Actions principales">
        <DockAction icon="calendar" label="Planning" onPress={() => setScheduleWeek('')} />
        <DockAction icon="plus" label="Signaler" onPress={() => setReportingAbsence(true)} />
        {user.role === 'store_manager' ? (
          <DockAction icon="check" label="À traiter" badge={pendingTaskCount} onPress={() => setManagerInboxOpen(true)} />
        ) : (
          <DockAction icon="alert" label="Urgences" onPress={() => setShowingEmergency(true)} />
        )}
        {user.role === 'store_manager' && <DockAction icon="alert" label="Urgences" onPress={() => setShowingEmergency(true)} />}
      </View>

      {canPublish && (
        <Pressable onPress={() => setPublishing(true)} accessibilityRole="button" accessibilityLabel="Nouvelle publication" style={s.fab}>
          <Text style={s.fabText}>＋ Publier</Text>
        </Pressable>
      )}
      {publishing && <PublishScreen onClose={() => setPublishing(false)} onPublished={onPublished} />}
      {scheduleWeek !== null && <ScheduleScreen initialWeek={scheduleWeek || undefined} onClose={() => setScheduleWeek(null)} />}
      {reportingAbsence && <ReportAbsenceScreen onClose={() => setReportingAbsence(false)} />}
      {showingEmergency && <EmergencyScreen onClose={() => setShowingEmergency(false)} />}
      {managerInboxOpen && <ManagerInboxScreen onClose={() => { setManagerInboxOpen(false); void refreshManagerTaskCount(); }} onTasksChanged={setPendingTaskCount} />}

      <Modal
        visible={accountOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { setAccountOpen(false); setConfirmSignOut(false); }}
      >
        <View style={s.accountModalRoot}>
          <Pressable
            style={s.accountBackdrop}
            onPress={() => { setAccountOpen(false); setConfirmSignOut(false); }}
            accessibilityRole="button"
            accessibilityLabel="Fermer le menu du compte"
          />
          <View style={s.accountSheet} accessibilityViewIsModal>
            <View style={s.accountSheetTop}>
              <View style={s.accountLargeAvatar}>
                <Text style={s.accountLargeInitials}>{`${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() || '•'}</Text>
              </View>
              <View style={s.accountIdentity}>
                <Text style={s.accountName}>{user.firstName} {user.lastName}</Text>
                <Text style={s.accountRole}>{roleLabel(user.role, user.departmentId)}</Text>
              </View>
              <Pressable
                onPress={() => { setAccountOpen(false); setConfirmSignOut(false); }}
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                hitSlop={10}
                style={s.accountClose}
              ><Text style={s.accountCloseText}>×</Text></Pressable>
            </View>
            {!confirmSignOut && (
              <View>
                <Text style={s.menuSectionTitle}>VOTRE COMPTE</Text>
                <AccountMenuRow
                  icon="⌑"
                  title="Changer le mot de passe"
                  subtitle="Sécurisez votre compte professionnel"
                  onPress={() => { setAccountOpen(false); setPasswordChangeOpen(true); }}
                />
                <AccountMenuRow
                  icon="◉"
                  title="Notifications"
                  subtitle="Gérer les autorisations de cet appareil"
                  onPress={() => { void openNotificationSettings(); }}
                />
                <AccountMenuRow
                  icon="i"
                  title="Aide et confidentialité"
                  subtitle="Support RH et version de l’application"
                  onPress={() => { setAccountOpen(false); showAppHelp(); }}
                />
              </View>
            )}
            {confirmSignOut ? (
              <View style={s.signOutConfirm}>
                <Text style={s.signOutQuestion}>Voulez-vous vraiment vous déconnecter de ce compte ?</Text>
                <View style={s.signOutActions}>
                  <Pressable
                    onPress={() => setConfirmSignOut(false)}
                    accessibilityRole="button"
                    style={[s.accountAction, s.cancelAction]}
                  ><Text style={s.cancelActionText}>Annuler</Text></Pressable>
                  <Pressable
                    onPress={handleSignOut}
                    disabled={signingOut}
                    accessibilityRole="button"
                    style={[s.accountAction, s.signOutAction, signingOut && s.disabledAction]}
                  ><Text style={s.signOutActionText}>{signingOut ? 'Déconnexion…' : 'Confirmer'}</Text></Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                onPress={() => setConfirmSignOut(true)}
                accessibilityRole="button"
                style={s.signOutMenuItem}
              >
                <Text style={s.signOutIcon}>↪</Text>
                <Text style={s.signOutMenuText}>Se déconnecter</Text>
              </Pressable>
            )}
          </View>
        </View>
      </Modal>
      <Modal visible={passwordChangeOpen} animationType="slide" onRequestClose={() => setPasswordChangeOpen(false)}>
        <ChangePasswordScreen onClose={() => setPasswordChangeOpen(false)} />
      </Modal>
    </SafeAreaView>
  );
}

function roleLabel(role: string, departmentId?: string | null) {
  if (role === 'store_manager') return departmentId ? 'Manager de rayon' : 'Manager magasin';
  return ({ hr_admin: 'Administration RH', employee: 'Collaborateur', super_admin: 'Super administrateur' } as Record<string, string>)[role] ?? role;
}

function AccountMenuRow({ icon, title, subtitle, onPress }: { icon: string; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.accountMenuRow, pressed && s.accountMenuRowPressed]}>
      <View style={s.accountMenuIcon}><Text style={s.accountMenuIconText}>{icon}</Text></View>
      <View style={s.accountMenuCopy}>
        <Text style={s.accountMenuTitle}>{title}</Text>
        <Text style={s.accountMenuSubtitle}>{subtitle}</Text>
      </View>
      <Text style={s.accountMenuChevron}>›</Text>
    </Pressable>
  );
}

type DockIconName = 'calendar' | 'plus' | 'check' | 'alert';

function DockIcon({ name }: { name: DockIconName }) {
  if (name === 'calendar') {
    return (
      <View style={s.calendarIcon}>
        <View style={s.calendarRings}><View style={s.calendarRing} /><View style={s.calendarRing} /></View>
        <View style={s.calendarRule} />
        <View style={s.calendarDate}><View style={s.calendarDateDot} /></View>
      </View>
    );
  }
  if (name === 'plus') {
    return <View style={s.plusIcon}><View style={s.plusHorizontal} /><View style={s.plusVertical} /></View>;
  }
  if (name === 'check') {
    return <View style={s.checkIcon}><Text style={s.checkGlyph}>✓</Text></View>;
  }
  return (
    <View style={s.alertIcon}>
      <View style={s.alertTriangle} />
      <Text style={s.alertMark}>!</Text>
    </View>
  );
}

function DockAction({ icon, label, onPress, badge }: { icon: DockIconName; label: string; onPress: () => void; badge?: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} demandes en attente` : label} style={({ pressed }) => [s.dockAction, pressed && s.dockActionPressed]}>
      <View style={[s.dockIconWrap, s[`dockIconBg_${icon}`]]}>
        <DockIcon name={icon} />
        {!!badge && <View style={s.dockBadge}><Text style={s.dockBadgeText}>{badge > 99 ? '99+' : badge}</Text></View>}
      </View>
      <Text style={s.dockLabel}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  brandMark: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: '#fff', fontSize: 21, fontWeight: '900', lineHeight: 24 },
  brandName: { marginLeft: 9, color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  accountButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.infoBg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  accountInitials: { color: colors.primary, fontWeight: '800', fontSize: 13 },
  accountModalRoot: { flex: 1, justifyContent: 'flex-end' },
  accountBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15, 23, 42, 0.42)' },
  accountSheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 30, borderWidth: 1, borderColor: colors.border },
  accountSheetTop: { flexDirection: 'row', alignItems: 'center', paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.border },
  accountLargeAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.infoBg, alignItems: 'center', justifyContent: 'center' },
  accountLargeInitials: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  accountIdentity: { flex: 1, marginLeft: 12 },
  accountName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  accountRole: { color: colors.muted, fontSize: 13, marginTop: 3 },
  menuSectionTitle: { color: '#84938B', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginTop: 20, marginBottom: 7 },
  accountMenuRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#EEF2EF' },
  accountMenuRowPressed: { opacity: 0.65 },
  accountMenuIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#E8F3ED', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  accountMenuIconText: { color: '#176B5B', fontSize: 19, fontWeight: '800' },
  accountMenuCopy: { flex: 1 },
  accountMenuTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  accountMenuSubtitle: { color: colors.muted, fontSize: 11, marginTop: 3 },
  accountMenuChevron: { color: '#9AA79F', fontSize: 24, marginLeft: 8 },
  accountClose: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  accountCloseText: { color: colors.muted, fontSize: 23, lineHeight: 26 },
  signOutMenuItem: { minHeight: 52, flexDirection: 'row', alignItems: 'center', marginTop: 12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#FFF5F5' },
  signOutIcon: { color: '#C2413B', fontSize: 20, marginRight: 10 },
  signOutMenuText: { color: '#B42318', fontSize: 15, fontWeight: '700' },
  signOutConfirm: { paddingTop: 16 },
  signOutQuestion: { color: colors.text, fontSize: 14, lineHeight: 21 },
  signOutActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
  accountAction: { minHeight: 44, minWidth: 104, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cancelAction: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cancelActionText: { color: colors.text, fontWeight: '700' },
  signOutAction: { backgroundColor: '#B42318' },
  signOutActionText: { color: '#fff', fontWeight: '700' },
  disabledAction: { opacity: 0.65 },
  title: { fontSize: 25, fontWeight: '800', color: colors.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 5, lineHeight: 20 },
  actionDock: { minHeight: 76, flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-around', backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: '#E7EDE9', paddingHorizontal: 8, paddingTop: 9, paddingBottom: 5, elevation: 12, shadowColor: '#173B2D', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: -4 }, overflow: 'visible' },
  dockAction: { flex: 1, minHeight: 62, alignItems: 'center', justifyContent: 'center', borderRadius: 14, gap: 4 },
  dockActionPressed: { backgroundColor: '#F4F8F5', transform: [{ scale: 0.96 }] },
  dockIconWrap: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  dockIconBg_calendar: { backgroundColor: '#E8F3ED' },
  dockIconBg_plus: { backgroundColor: '#EAF0FC' },
  dockIconBg_check: { backgroundColor: '#F3F0E5' },
  dockIconBg_alert: { backgroundColor: '#FCECEB' },
  calendarIcon: { width: 18, height: 18, borderWidth: 1.8, borderColor: '#176B5B', borderRadius: 5, marginTop: 2, alignItems: 'center' },
  calendarRings: { position: 'absolute', top: -4, left: 3, right: 3, flexDirection: 'row', justifyContent: 'space-between' },
  calendarRing: { width: 2, height: 5, borderRadius: 1, backgroundColor: '#176B5B' },
  calendarRule: { position: 'absolute', top: 5, left: 1, right: 1, height: 1.5, backgroundColor: '#176B5B' },
  calendarDate: { width: 5, height: 5, marginTop: 8, borderRadius: 1.5, backgroundColor: '#176B5B', alignItems: 'center', justifyContent: 'center' },
  calendarDateDot: { width: 1.5, height: 1.5, borderRadius: 1, backgroundColor: '#E8F3ED' },
  plusIcon: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.8, borderColor: '#315FAD', alignItems: 'center', justifyContent: 'center' },
  plusHorizontal: { position: 'absolute', width: 10, height: 1.8, borderRadius: 1, backgroundColor: '#315FAD' },
  plusVertical: { position: 'absolute', width: 1.8, height: 10, borderRadius: 1, backgroundColor: '#315FAD' },
  checkIcon: { width: 20, height: 20, borderRadius: 7, borderWidth: 1.8, borderColor: '#856B2D', alignItems: 'center', justifyContent: 'center' },
  checkGlyph: { color: '#856B2D', fontSize: 14, fontWeight: '900', lineHeight: 17, marginTop: -1 },
  alertIcon: { width: 21, height: 20, alignItems: 'center', justifyContent: 'center' },
  alertTriangle: { position: 'absolute', width: 0, height: 0, borderLeftWidth: 10, borderRightWidth: 10, borderBottomWidth: 18, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#C94842' },
  alertMark: { color: '#C94842', fontSize: 10, lineHeight: 14, fontWeight: '900', marginTop: 4 },
  dockLabel: { marginTop: 1, color: '#64766C', fontSize: 10, fontWeight: '700', letterSpacing: 0.1 },
  dockBadge: { position: 'absolute', top: -3, right: -3, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.card },
  dockBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  hidden: { display: 'none' },
  fab: {
    position: 'absolute', right: 20, bottom: 82, minHeight: 54, paddingHorizontal: 22, borderRadius: 18,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', elevation: 5,
    shadowColor: colors.primary, shadowOpacity: 0.22, shadowRadius: 12, shadowOffset: { width: 0, height: 6 },
  },
  fabText: { color: '#fff', fontSize: 17, fontWeight: '800' },
});
