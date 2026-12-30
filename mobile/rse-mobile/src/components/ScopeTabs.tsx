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
            style={[s.tab, selected && s.tabSelected]}
          >
            <Text style={[s.label, selected && s.labelSelected]}>
              {t.label}{(badges?.[t.key] ?? 0) > 0 ? ' ●' : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', marginHorizontal: 20, marginVertical: 12, backgroundColor: colors.surface, borderRadius: 14, padding: 4 },
  tab: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  tabSelected: { backgroundColor: colors.card, shadowColor: '#101828', shadowOpacity: 0.08, shadowRadius: 5, elevation: 2 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted },
  labelSelected: { color: colors.text, fontWeight: '800' },
});
