import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput,
} from 'react-native';
import { changePassword } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { Banner, colors, Field, LinkButton, PrimaryButton } from '../components/ui';

type Errs = Partial<Record<'currentPassword' | 'newPassword' | 'confirm', string>>;

/** Affiché tant que mustChangePassword = true (mot de passe temporaire remis par les RH). */
export function ChangePasswordScreen() {
  const { session, completePasswordChange, signOut } = useAuth();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Errs>({});
  const newRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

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
      const { accessToken } = await changePassword({ currentPassword, newPassword });
      await completePasswordChange(accessToken); // le root bascule vers l'app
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
          <Text style={styles.title} accessibilityRole="header">Choisissez votre mot de passe</Text>
          <Text style={styles.subtitle}>
            Bonjour {session?.user.firstName}. Pour protéger votre compte, remplacez le mot de passe temporaire
            donné par vos RH.
          </Text>

          {error && <Banner kind="error" text={error} />}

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
          <LinkButton title="Se déconnecter" onPress={() => signOut()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: 24, paddingTop: 48 },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 16, color: colors.muted, marginTop: 8, marginBottom: 28, lineHeight: 22 },
});
