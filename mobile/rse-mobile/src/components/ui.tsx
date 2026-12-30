import React, { forwardRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View,
} from 'react-native';

export const colors = {
  bg: '#F6F8FB', card: '#FFFFFF', text: '#182230', muted: '#667085', border: '#E4E7EC',
  primary: '#175CD3', primaryDisabled: '#84ADFF',
  danger: '#B42318', dangerBg: '#FEF3F2',
  info: '#175CD3', infoBg: '#EFF8FF',
  success: '#067647', successBg: '#ECFDF3',
  warning: '#B54708', warningBg: '#FFFAEB',
  surface: '#F2F4F7',
};

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  hint?: string;
  passwordToggle?: boolean; // bouton Afficher / Masquer
}

type TextInputRef = React.ElementRef<typeof TextInput>;

/** Champ avec libellé toujours visible (pas seulement un placeholder) et zone tactile >= 52 dp. */
export const Field = forwardRef<TextInputRef, FieldProps>(function Field(
  { label, error, hint, passwordToggle, ...props }, ref,
) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={s.fieldWrap}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.inputRow, !!error && s.inputRowError]}>
        <TextInput
          ref={ref}
          style={s.input}
          placeholderTextColor={colors.muted}
          accessibilityLabel={label}
          {...props}
          secureTextEntry={passwordToggle ? hidden : props.secureTextEntry}
        />
        {passwordToggle && (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Afficher le mot de passe' : 'Masquer le mot de passe'}
            style={s.toggle}
          >
            <Text style={s.toggleText}>{hidden ? 'Afficher' : 'Masquer'}</Text>
          </Pressable>
        )}
      </View>
      {error ? (
        <Text style={s.errorText} accessibilityLiveRegion="polite">{error}</Text>
      ) : hint ? (
        <Text style={s.hint}>{hint}</Text>
      ) : null}
    </View>
  );
});

export function PrimaryButton(
  { title, onPress, loading, disabled }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean },
) {
  const inactive = loading || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      style={({ pressed }) => [s.button, inactive && s.buttonDisabled, pressed && s.buttonPressed]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>{title}</Text>}
    </Pressable>
  );
}

export function LinkButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8} style={s.link}>
      <Text style={s.linkText}>{title}</Text>
    </Pressable>
  );
}

export function Banner({ kind, text }: { kind: 'error' | 'info'; text: string }) {
  const isError = kind === 'error';
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[s.banner, {
        backgroundColor: isError ? colors.dangerBg : colors.infoBg,
        borderColor: isError ? '#FDA29B' : '#B2CCFF',
      }]}
    >
      <Text style={[s.bannerText, { color: isError ? colors.danger : colors.info }]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  fieldWrap: { marginBottom: 18 },
  label: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 8, letterSpacing: 0.15 },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 54, borderWidth: 1, borderColor: colors.border,
    borderRadius: 14, backgroundColor: colors.card, paddingHorizontal: 15,
  },
  inputRowError: { borderColor: colors.danger },
  input: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 12 },
  toggle: { paddingLeft: 12, paddingVertical: 8 },
  toggleText: { color: colors.primary, fontWeight: '600', fontSize: 15 },
  errorText: { color: colors.danger, fontSize: 14, marginTop: 6 },
  hint: { color: colors.muted, fontSize: 14, marginTop: 6 },
  button: {
    minHeight: 56, borderRadius: 15, backgroundColor: colors.primary, alignItems: 'center',
    justifyContent: 'center', marginTop: 10,
  },
  buttonDisabled: { backgroundColor: colors.primaryDisabled },
  buttonPressed: { opacity: 0.85 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: 0.15 },
  link: { alignItems: 'center', paddingVertical: 14 },
  linkText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  banner: { borderRadius: 14, padding: 15, marginBottom: 18, borderWidth: 1, borderColor: '#FDA29B' },
  bannerText: { fontSize: 14, lineHeight: 21, fontWeight: '500' },
});
