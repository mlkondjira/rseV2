import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { OtpChannel, requestOtp } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { Banner, colors, Field, LinkButton, PrimaryButton } from '../components/ui';
import { DEFAULT_COUNTRY_CODE } from '../config';
import { loadCompanyCode } from '../lib/secureStorage';
import { maskPhone, toE164 } from '../lib/phone';

const COMPANY_RE = /^[A-Za-z0-9_-]{3,20}$/;
const MAX_SENDS = 3; // aligné sur le serveur (3 envois / 10 min)

/**
 * Connexion par téléphone en 2 étapes :
 *  1. numéro + code entreprise -> le serveur envoie un code (WhatsApp d'abord)
 *  2. saisie du code ; "Recevoir par SMS" si WhatsApp n'a rien livré
 */
export function OtpLoginScreen({ onBack }: { onBack: () => void }) {
  const { signInWithOtp, notice, clearNotice } = useAuth();

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [companyCode, setCompanyCode] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [code, setCode] = useState('');
  const [channel, setChannel] = useState<OtpChannel>('whatsapp');
  const [cooldown, setCooldown] = useState(0);
  const [sends, setSends] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ company?: string; phone?: string }>({});
  const phoneRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const codeRef = useRef<React.ElementRef<typeof TextInput>>(null);

  const phone = useMemo(() => toE164(phoneInput, DEFAULT_COUNTRY_CODE), [phoneInput]);

  useEffect(() => { loadCompanyCode().then((c) => c && setCompanyCode(c)); }, []);

  // Compte à rebours avant de pouvoir redemander un code
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  /** `forced` impose un canal (bouton SMS / WhatsApp) ; sans lui, le serveur choisit (WhatsApp d'abord). */
  async function send(forced?: OtpChannel) {
    if (loading) return;
    clearNotice();
    setError(null);
    const errs: typeof fieldError = {};
    if (!COMPANY_RE.test(companyCode.trim())) errs.company = 'Entrez le code de votre entreprise.';
    if (!phone) errs.phone = 'Numéro invalide. Exemple : 77 123 45 67';
    setFieldError(errs);
    if (errs.company || errs.phone) return;

    setLoading(true);
    try {
      const r = await requestOtp({ companyCode: companyCode.trim(), phone: phone!, ...(forced ? { channel: forced } : {}) });
      setChannel(r.channel);
      setCooldown(r.resendAfterSec);
      setSends((n) => n + 1);
      setCode('');
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 200);
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setLoading(false);
    }
  }

  async function verify(value: string) {
    if (value.length !== 6 || loading) return;
    setLoading(true);
    setError(null);
    try {
      await signInWithOtp({ companyCode: companyCode.trim(), phone: phone!, code: value });
      // Succès : le composant racine bascule vers l'écran suivant
    } catch (e) {
      setError(describeError(e).message);
      setCode('');
      codeRef.current?.focus();
    } finally {
      setLoading(false);
    }
  }

  const onCodeChange = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) void verify(digits); // envoi automatique dès le 6e chiffre
  };

  const canResend = cooldown <= 0 && sends < MAX_SENDS && !loading;

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.brandRow}>
            <View style={s.brandMark}><Text style={s.brandLetter}>r</Text></View>
            <Text style={s.brandName}>RÉSEAU ÉQUIPE</Text>
          </View>
          <Text style={s.eyebrow}>CONNEXION SÉCURISÉE</Text>
          <Text style={s.title} accessibilityRole="header">Votre téléphone, votre accès.</Text>

          {notice && <Banner kind="info" text={notice} />}
          {error && <Banner kind="error" text={error} />}

          {step === 'phone' ? (
            <>
              <Text style={s.subtitle}>
                Entrez votre numéro de téléphone : nous vous envoyons un code de connexion sur WhatsApp.
              </Text>
              <Field
                label="Code entreprise" value={companyCode} onChangeText={setCompanyCode} error={fieldError.company}
                autoCapitalize="characters" autoCorrect={false} returnKeyType="next" blurOnSubmit={false}
                onSubmitEditing={() => phoneRef.current?.focus()} editable={!loading}
              />
              <Field
                ref={phoneRef} label="Numéro de téléphone" value={phoneInput} onChangeText={setPhoneInput}
                error={fieldError.phone} hint={`Sans le +. Indicatif ajouté automatiquement : ${DEFAULT_COUNTRY_CODE}`}
                keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber"
                returnKeyType="go" onSubmitEditing={() => send()} editable={!loading}
              />
              <PrimaryButton title="Recevoir mon code" onPress={() => send()} loading={loading} />
              <Text style={s.help}>
                Votre numéro doit avoir été enregistré par vos RH. Sinon, demandez-leur de le faire.
              </Text>
            </>
          ) : (
            <>
              <Text style={s.subtitle}>
                {channel === 'whatsapp'
                  ? `Un code vous a été envoyé sur WhatsApp au ${maskPhone(phone!)}. Ouvrez WhatsApp pour le lire.`
                  : `Un code vous a été envoyé par SMS au ${maskPhone(phone!)}.`}
              </Text>
              <Field
                ref={codeRef} label="Code à 6 chiffres" value={code} onChangeText={onCodeChange}
                keyboardType="number-pad" maxLength={6} autoComplete="sms-otp" textContentType="oneTimeCode"
                editable={!loading} hint="Le code est valable 5 minutes."
              />
              <PrimaryButton title="Valider" onPress={() => verify(code)} loading={loading} disabled={code.length !== 6} />

              {sends >= MAX_SENDS ? (
                <Text style={s.help}>Trop de demandes. Patientez 10 minutes ou contactez vos RH.</Text>
              ) : (
                <>
                  {/* Rien reçu sur WhatsApp ? Bascule explicite sur SMS */}
                  {channel === 'whatsapp'
                    ? <LinkButton title={cooldown > 0 ? `Pas de WhatsApp ? Recevoir par SMS (${cooldown} s)` : 'Pas de WhatsApp ? Recevoir par SMS'} onPress={() => canResend && send('sms')} />
                    : <LinkButton title={cooldown > 0 ? `Renvoyer le code (${cooldown} s)` : 'Renvoyer le code par SMS'} onPress={() => canResend && send('sms')} />}
                  {channel === 'whatsapp' && cooldown <= 0 && (
                    <LinkButton title="Renvoyer sur WhatsApp" onPress={() => canResend && send('whatsapp')} />
                  )}
                </>
              )}
              <LinkButton title="Changer de numéro" onPress={() => { setStep('phone'); setError(null); setCode(''); }} />
            </>
          )}

          <LinkButton title="Utiliser mon matricule et mon mot de passe" onPress={onBack} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 30, paddingBottom: 32, flexGrow: 1, justifyContent: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 42 },
  brandMark: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: '#fff', fontSize: 25, fontWeight: '900', lineHeight: 29 },
  brandName: { marginLeft: 11, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: colors.muted },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: colors.primary, marginBottom: 8 },
  title: { fontSize: 30, fontWeight: '800', color: colors.text, letterSpacing: -0.7, lineHeight: 36, marginBottom: 12 },
  subtitle: { fontSize: 15, color: colors.muted, marginTop: 4, marginBottom: 22, lineHeight: 22 },
  help: { fontSize: 14, color: colors.muted, lineHeight: 20, textAlign: 'center', marginTop: 16 },
});
