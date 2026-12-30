import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { FeedScope } from '../api/posts';
import { colors } from './ui';

export interface TabDef { key: FeedScope; label: string }

export function ScopeTabs(
  { tabs, active, onChange, badges }: { tabs: TabDef[]; active: FeedScope; onChange: (k: FeedScope) => void; badges?: Partial<Record<FeedScope, number>> },
) {
  return (
    <View style={s.row} accessibilityRole="tablist">
      {tabs.map((t) => {
        const selected = t.key === active;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={({ pressed }) => [s.tab, selected && s.tabSelected, pressed && { opacity: 0.8 }]}
          >
            <View style={s.tabInner}>
              <Text style={[s.label, selected && s.labelSelected]}>{t.label}</Text>
              {(badges?.[t.key] ?? 0) > 0 && <View style={s.dot} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', marginHorizontal: 16, marginVertical: 12, backgroundColor: '#EAEFF5', borderRadius: 15, padding: 4 },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  tabSelected: { backgroundColor: colors.card, shadowColor: '#101828', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  tabInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted },
  labelSelected: { color: colors.text, fontWeight: '800' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
});
