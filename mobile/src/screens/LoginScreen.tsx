import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { Banner, colors, Field, LinkButton, PrimaryButton } from '../components/ui';
import { loadCompanyCode } from '../lib/secureStorage';

// Mêmes règles que l'API (validators/auth.validator.ts) : on évite un aller-retour réseau inutile
const COMPANY_RE = /^[A-Za-z0-9_-]{3,20}$/;
const EMPLOYEE_RE = /^[A-Za-z0-9._/-]{1,50}$/;

type FieldErrors = Partial<Record<'companyCode' | 'employeeNumber' | 'password', string>>;

export function LoginScreen({ onUseOtp }: { onUseOtp: () => void }) {
  const { signIn, notice, clearNotice } = useAuth();

  const [companyCode, setCompanyCode] = useState('');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const employeeRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  // Pré-remplit le code entreprise de la dernière connexion
  useEffect(() => {
    loadCompanyCode().then((code) => code && setCompanyCode(code));
  }, []);

  function validate(): FieldErrors {
    const errs: FieldErrors = {};
    if (!COMPANY_RE.test(companyCode.trim())) errs.companyCode = 'Entrez le code de votre entreprise (3 à 20 caractères).';
    if (!EMPLOYEE_RE.test(employeeNumber.trim())) errs.employeeNumber = 'Entrez votre matricule.';
    if (!password) errs.password = 'Entrez votre mot de passe.';
    return errs;
  }

  async function onSubmit() {
    if (loading) return; // anti double-appui
    clearNotice();
    setError(null);

    const errs = validate();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      await signIn({ companyCode: companyCode.trim(), employeeNumber: employeeNumber.trim(), password });
      // Succès : le composant racine bascule tout seul vers l'écran suivant
    } catch (e) {
      const d = describeError(e);
      setError(d.message);
      if (d.clearPassword) {
        setPassword('');
        passwordRef.current?.focus();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">Connexion</Text>
          <Text style={styles.subtitle}>Utilisez votre matricule. Aucune adresse e-mail n'est nécessaire.</Text>

          {notice && <Banner kind="info" text={notice} />}
          {error && <Banner kind="error" text={error} />}

          <Field
            label="Code entreprise"
            value={companyCode}
            onChangeText={(v) => { setCompanyCode(v); setFieldErrors((f) => ({ ...f, companyCode: undefined })); }}
            error={fieldErrors.companyCode}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="next"
            onSubmitEditing={() => employeeRef.current?.focus()}
            blurOnSubmit={false}
            editable={!loading}
          />
          <Field
            ref={employeeRef}
            label="Matricule"
            value={employeeNumber}
            onChangeText={(v) => { setEmployeeNumber(v); setFieldErrors((f) => ({ ...f, employeeNumber: undefined })); }}
            error={fieldErrors.employeeNumber}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            blurOnSubmit={false}
            editable={!loading}
          />
          <Field
            ref={passwordRef}
            label="Mot de passe"
            value={password}
            onChangeText={(v) => { setPassword(v); setFieldErrors((f) => ({ ...f, password: undefined })); }}
            error={fieldErrors.password}
            passwordToggle
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
            editable={!loading}
          />

          <PrimaryButton title="Se connecter" onPress={onSubmit} loading={loading} />
          <LinkButton title="Me connecter avec mon téléphone (code)" onPress={onUseOtp} />

          <View style={styles.help}>
            <Text style={styles.helpText}>
              Première connexion ou mot de passe oublié ? Demandez à vos RH ou à votre responsable de vous
              donner un mot de passe temporaire.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: 24, paddingTop: 48 },
  title: { fontSize: 30, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 16, color: colors.muted, marginTop: 8, marginBottom: 28, lineHeight: 22 },
  help: { marginTop: 24 },
  helpText: { fontSize: 14, color: colors.muted, lineHeight: 20, textAlign: 'center' },
});
