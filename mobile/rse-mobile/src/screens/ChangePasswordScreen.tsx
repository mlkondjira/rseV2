import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { changePassword } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { Banner, colors, Field, LinkButton, PrimaryButton } from '../components/ui';

type Errs = Partial<Record<'currentPassword' | 'newPassword' | 'confirm', string>>;

/** Affiché tant que mustChangePassword = true (mot de passe temporaire remis par les RH). */
export function ChangePasswordScreen({ onClose }: { onClose?: () => void } = {}) {
  const { session, completePasswordChange, signOut } = useAuth();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Errs>({});
  const newRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const confirmRef = useRef<React.ElementRef<typeof TextInput>>(null);

  function validate(): Errs {
    const e: Errs = {};
    if (!currentPassword) e.currentPassword = 'Entrez votre mot de passe temporaire.';
    if (newPassword.length < 8) e.newPassword = 'Au moins 8 caractères.';
    else if (newPassword === currentPassword) e.newPassword = 'Le nouveau mot de passe doit être différent.';
    if (confirm !== newPassword) e.confirm = 'Les deux mots de passe ne sont pas identiques.';
    return e;
  }

  async function onSubmit() {
    if (loading) return;
    setError(null);
    const v = validate();
    setErrs(v);
    if (Object.keys(v).length > 0) return;

    setLoading(true);
    try {
      const { accessToken, refreshToken } = await changePassword({ currentPassword, newPassword });
      await completePasswordChange(accessToken, refreshToken); // le root bascule vers l'app
      onClose?.();
    } catch (e) {
      const d = describeError(e);
      if (d.field) setErrs({ [d.field]: d.message });
      else setError(d.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandLetter}>r</Text></View>
            <Text style={styles.brandName}>RÉSEAU ÉQUIPE</Text>
          </View>
          <Text style={styles.eyebrow}>SÉCURISATION DU COMPTE</Text>
          {onClose && (
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Retour au profil" style={styles.closeButton}>
              <Text style={styles.closeButtonText}>‹ Retour au profil</Text>
            </Pressable>
          )}
          <Text style={styles.title} accessibilityRole="header">Choisissez votre mot de passe</Text>
          <Text style={styles.subtitle}>
            Bonjour {session?.user.firstName}. Pour protéger votre compte, remplacez le mot de passe temporaire
            donné par vos RH.
          </Text>

          {error && <Banner kind="error" text={error} />}

          <View style={styles.formCard}>
          <Field
            label="Mot de passe temporaire"
            value={currentPassword}
            onChangeText={setCurrent}
            error={errs.currentPassword}
            passwordToggle
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => newRef.current?.focus()}
            blurOnSubmit={false}
            editable={!loading}
          />
          <Field
            ref={newRef}
            label="Nouveau mot de passe"
            value={newPassword}
            onChangeText={setNew}
            error={errs.newPassword}
            hint="8 caractères minimum. Évitez votre matricule ou votre date de naissance."
            passwordToggle
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
            blurOnSubmit={false}
            editable={!loading}
          />
          <Field
            ref={confirmRef}
            label="Confirmer le nouveau mot de passe"
            value={confirm}
            onChangeText={setConfirm}
            error={errs.confirm}
            passwordToggle
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
            editable={!loading}
          />

          <PrimaryButton title="Enregistrer" onPress={onSubmit} loading={loading} />
          </View>
          <LinkButton title="Se déconnecter" onPress={() => signOut()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 32, flexGrow: 1, justifyContent: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 38 },
  closeButton: { alignSelf: 'flex-start', marginBottom: 16, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12, backgroundColor: colors.surface },
  closeButtonText: { fontSize: 14, fontWeight: '700', color: colors.text },
  brandMark: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: '#fff', fontSize: 25, fontWeight: '900', lineHeight: 29 },
  brandName: { marginLeft: 11, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: colors.muted },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: colors.primary, marginBottom: 8 },
  title: { fontSize: 30, fontWeight: '800', color: colors.text, letterSpacing: -0.7 },
  subtitle: { fontSize: 15, color: colors.muted, marginTop: 8, marginBottom: 22, lineHeight: 22 },
  formCard: { backgroundColor: colors.card, borderRadius: 22, padding: 20, borderWidth: 1, borderColor: colors.border, shadowColor: '#101828', shadowOpacity: 0.04, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 2 },
});
