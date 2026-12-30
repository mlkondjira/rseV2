import React, { forwardRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View,
} from 'react-native';

export const colors = {
  bg: '#F6F7F9', card: '#FFFFFF', text: '#14181F', muted: '#5B6573', border: '#C9CFD8',
  primary: '#1B5EE6', primaryDisabled: '#9DB6F2',
  danger: '#B3261E', dangerBg: '#FDECEA', info: '#174EA6', infoBg: '#EAF1FE',
};

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  hint?: string;
  passwordToggle?: boolean; // bouton Afficher / Masquer
}

/** Champ avec libellé toujours visible (pas seulement un placeholder) et zone tactile >= 52 dp. */
export const Field = forwardRef<TextInput, FieldProps>(function Field(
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
      style={[s.banner, { backgroundColor: isError ? colors.dangerBg : colors.infoBg }]}
    >
      <Text style={[s.bannerText, { color: isError ? colors.danger : colors.info }]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  fieldWrap: { marginBottom: 16 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: 6 },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 52, borderWidth: 1.5, borderColor: colors.border,
    borderRadius: 12, backgroundColor: colors.card, paddingHorizontal: 14,
  },
  inputRowError: { borderColor: colors.danger },
  input: { flex: 1, fontSize: 17, color: colors.text, paddingVertical: 12 },
  toggle: { paddingLeft: 12, paddingVertical: 8 },
  toggleText: { color: colors.primary, fontWeight: '600', fontSize: 15 },
  errorText: { color: colors.danger, fontSize: 14, marginTop: 6 },
  hint: { color: colors.muted, fontSize: 14, marginTop: 6 },
  button: {
    minHeight: 54, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center',
    justifyContent: 'center', marginTop: 8,
  },
  buttonDisabled: { backgroundColor: colors.primaryDisabled },
  buttonPressed: { opacity: 0.85 },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  link: { alignItems: 'center', paddingVertical: 14 },
  linkText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  banner: { borderRadius: 12, padding: 14, marginBottom: 16 },
  bannerText: { fontSize: 15, lineHeight: 21 },
});
