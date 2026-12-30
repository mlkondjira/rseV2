import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, LinkButton } from './ui';

export interface Option { id: string; label: string; subtitle?: string }

/** Liste de choix plein écran avec recherche (magasins, rayons) : plus fiable qu'un menu déroulant sur mobile. */
export function OptionPicker(
  { title, options, onSelect, onClose }: { title: string; options: Option[]; onSelect: (o: Option) => void; onClose: () => void },
) {
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? options.filter((o) => `${o.label} ${o.subtitle ?? ''}`.toLowerCase().includes(n)) : options;
  }, [q, options]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">{title}</Text>
          <LinkButton title="Fermer" onPress={onClose} />
        </View>
        {options.length > 8 && (
          <TextInput
            value={q} onChangeText={setQ} placeholder="Rechercher…" placeholderTextColor={colors.muted}
            style={s.search} autoCorrect={false} accessibilityLabel="Rechercher"
          />
        )}
        <FlatList
          data={filtered}
          keyExtractor={(o) => o.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={s.empty}>Aucun résultat.</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => onSelect(item)} accessibilityRole="button" style={({ pressed }) => [s.row, pressed && s.pressed]}>
              <Text style={s.label}>{item.label}</Text>
              {!!item.subtitle && <Text style={s.sub}>{item.subtitle}</Text>}
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  search: {
    minHeight: 48, margin: 16, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border,
    backgroundColor: colors.card, fontSize: 16, color: colors.text,
  },
  row: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, justifyContent: 'center' },
  pressed: { backgroundColor: colors.surface },
  label: { fontSize: 17, fontWeight: '600', color: colors.text },
  sub: { fontSize: 14, color: colors.muted, marginTop: 2 },
  empty: { textAlign: 'center', color: colors.muted, padding: 24 },
});
