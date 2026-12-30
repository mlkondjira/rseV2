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

  const employeeRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ElementRef<typeof TextInput>>(null);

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
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandLetter}>r</Text></View>
            <Text style={styles.brandName}>RÉSEAU ÉQUIPE</Text>
          </View>
          <Text style={styles.eyebrow}>VOTRE ESPACE DE TRAVAIL</Text>
          <Text style={styles.title} accessibilityRole="header">Ravi de vous revoir.</Text>
          <Text style={styles.subtitle}>Connectez-vous avec les identifiants fournis par votre entreprise.</Text>

          {notice && <Banner kind="info" text={notice} />}
          {error && <Banner kind="error" text={error} />}

          <View style={styles.formCard}>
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
          </View>

          <View style={styles.help}>
            <Text style={styles.helpIcon}>i</Text>
            <Text style={styles.helpText}>Première connexion ou mot de passe oublié ? Demandez un mot de passe temporaire à vos RH ou à votre responsable.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 30, paddingBottom: 32, flexGrow: 1, justifyContent: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 44 },
  brandMark: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: '#fff', fontSize: 25, fontWeight: '900', lineHeight: 29 },
  brandName: { marginLeft: 11, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: colors.muted },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: colors.primary, marginBottom: 8 },
  title: { fontSize: 32, fontWeight: '800', color: colors.text, letterSpacing: -0.8 },
  subtitle: { fontSize: 15, color: colors.muted, marginTop: 9, marginBottom: 24, lineHeight: 22 },
  formCard: { backgroundColor: colors.card, borderRadius: 22, padding: 20, borderWidth: 1, borderColor: colors.border, shadowColor: '#101828', shadowOpacity: 0.04, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 2 },
  help: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 22, paddingHorizontal: 4 },
  helpIcon: { width: 20, height: 20, borderRadius: 10, overflow: 'hidden', textAlign: 'center', lineHeight: 20, color: colors.info, backgroundColor: colors.infoBg, fontSize: 12, fontWeight: '800' },
  helpText: { flex: 1, fontSize: 13, color: colors.muted, lineHeight: 19 },
});
