import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PushMessage } from '../push/usePush';
import { colors } from './ui';

/** Bannière affichée quand une notification arrive pendant que l'app est ouverte. Disparaît seule après 8 s. */
export function PushBanner({ message, onOpen, onDismiss }: { message: PushMessage; onOpen: () => void; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 8000);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  return (
    <View style={s.bar} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <View style={s.text}>
        <Text style={s.title} numberOfLines={1}>{message.title}</Text>
        {!!message.body && <Text style={s.body} numberOfLines={2}>{message.body}</Text>}
      </View>
      {(!!message.postId || message.type === 'schedule') && (
        <Pressable onPress={onOpen} accessibilityRole="button" style={s.open}>
          <Text style={s.openText}>Voir</Text>
        </Pressable>
      )}
      <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Fermer la notification" hitSlop={10} style={s.close}>
        <Text style={s.closeText}>✕</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 10, padding: 12,
    borderRadius: 14, backgroundColor: colors.text,
  },
  text: { flex: 1 },
  title: { color: '#fff', fontSize: 15, fontWeight: '800' },
  body: { color: '#D5DAE1', fontSize: 14, marginTop: 2 },
  open: { minHeight: 40, paddingHorizontal: 14, marginLeft: 10, borderRadius: 10, backgroundColor: colors.primary, justifyContent: 'center' },
  openText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  close: { paddingLeft: 12, paddingVertical: 6 },
  closeText: { color: '#D5DAE1', fontSize: 18 },
});
