import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View,
  ActivityIndicator,
} from 'react-native';
import { Comment, createComment, deleteComment, listComments } from '../api/engagement';
import { describeError } from '../auth/errorMessages';
import { getSocket } from '../realtime/socket';
import { formatRelative } from '../lib/format';
import { Banner, colors, LinkButton } from './ui';

interface Props {
  postId: string;
  allowComments: boolean;
  onClose: () => void;
  onCountChange: (delta: number) => void; // met à jour le compteur de la carte
}

export function CommentsSheet({ postId, allowComments, onClose, onCountChange }: Props) {
  const [items, setItems] = useState<Comment[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState(allowComments); // confirmé par le serveur au chargement
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async (cursor?: string) => {
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const page = await listComments(postId, cursor);
      setItems((prev) => (cursor ? [...prev, ...page.items.filter((c) => !prev.some((p) => p.id === c.id))] : page.items));
      setNextCursor(page.nextCursor);
      setOpen(page.commentsOpen);
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [postId]);

  useEffect(() => { void load(); }, [load]);

  // Temps réel : tant que cette fenêtre est ouverte, le serveur nous signale les commentaires de CE post.
  const nextCursorRef = useRef<string | null>(null);
  nextCursorRef.current = nextCursor;
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const watch = () => socket.emit('comments:watch', { postId }); // refait après chaque reconnexion
    const onNew = async (e: { postId: string }) => {
      // Si tout est chargé, on relit la liste (le serveur recalcule les droits de suppression) ; sinon le nouveau
      // commentaire (le plus récent) apparaîtra de lui-même au "Voir plus".
      if (e.postId !== postId || nextCursorRef.current) return;
      try {
        const page = await listComments(postId);
        setItems(page.items);
        setNextCursor(page.nextCursor);
      } catch { /* sera relu à la prochaine ouverture */ }
    };
    const onDeleted = (e: { postId: string; commentId: string }) => {
      if (e.postId === postId) setItems((prev) => prev.filter((c) => c.id !== e.commentId));
    };
    watch();
    socket.on('connect', watch);
    socket.on('comment:new', onNew);
    socket.on('comment:deleted', onDeleted);
    return () => {
      socket.emit('comments:unwatch', { postId });
      socket.off('connect', watch);
      socket.off('comment:new', onNew);
      socket.off('comment:deleted', onDeleted);
    };
  }, [postId]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const c = await createComment(postId, body);
      setItems((prev) => [...prev, c]);
      setText('');
      onCountChange(+1);
    } catch (e) {
      setError(describeError(e).message); // le texte saisi est conservé
    } finally {
      setSending(false);
    }
  }

  function confirmDelete(c: Comment) {
    Alert.alert('Supprimer ce commentaire ?', undefined, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer', style: 'destructive',
        onPress: async () => {
          try {
            await deleteComment(c.id);
            setItems((prev) => prev.filter((x) => x.id !== c.id));
            onCountChange(-1);
          } catch (e) { setError(describeError(e).message); }
        },
      },
    ]);
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">Commentaires</Text>
          <LinkButton title="Fermer" onPress={onClose} />
        </View>
        {error && <View style={s.pad}><Banner kind="error" text={error} /></View>}

        {loading ? (
          <View style={s.center}><ActivityIndicator size="large" color={colors.primary} /></View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(c) => c.id}
            contentContainerStyle={s.list}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={s.empty}>Aucun commentaire pour le moment.</Text>}
            renderItem={({ item }) => (
              <View style={s.comment}>
                <Text style={s.author}>{item.author?.name ?? 'Ancien employé'}</Text>
                <Text style={s.meta}>
                  {[item.author?.jobTitle, formatRelative(item.createdAt)].filter(Boolean).join(' · ')}
                </Text>
                <Text style={s.body}>{item.body}</Text>
                {item.canDelete && (
                  <Pressable onPress={() => confirmDelete(item)} accessibilityRole="button" hitSlop={8}>
                    <Text style={s.delete}>Supprimer</Text>
                  </Pressable>
                )}
              </View>
            )}
            ListFooterComponent={
              loadingMore ? <ActivityIndicator style={s.footer} color={colors.primary} />
              : nextCursor ? <LinkButton title="Voir plus de commentaires" onPress={() => load(nextCursor)} />
              : undefined
            }
          />
        )}

        {open ? (
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={s.composer}>
              <TextInput
                value={text} onChangeText={setText} placeholder="Écrire un commentaire…" placeholderTextColor={colors.muted}
                style={s.input} multiline maxLength={2000} editable={!sending} accessibilityLabel="Votre commentaire"
              />
              <Pressable
                onPress={send} disabled={!text.trim() || sending} accessibilityRole="button"
                style={[s.send, (!text.trim() || sending) && s.sendDisabled]}
              >
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.sendText}>Envoyer</Text>}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        ) : (
          <Text style={s.closed}>Les commentaires sont fermés pour cette publication.</Text>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  pad: { paddingHorizontal: 16, paddingTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16, flexGrow: 1 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 32, fontSize: 15 },
  comment: { backgroundColor: colors.card, borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: colors.border },
  author: { fontSize: 15, fontWeight: '700', color: colors.text },
  meta: { fontSize: 12, color: colors.muted, marginTop: 1, marginBottom: 6 },
  body: { fontSize: 16, lineHeight: 22, color: colors.text },
  delete: { color: colors.danger, fontWeight: '600', fontSize: 14, marginTop: 8 },
  footer: { marginVertical: 12 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  input: {
    flex: 1, maxHeight: 120, minHeight: 48, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12,
    borderWidth: 1.5, borderColor: colors.border, fontSize: 16, color: colors.text,
  },
  send: { minHeight: 48, minWidth: 92, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { backgroundColor: colors.primaryDisabled },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  closed: { textAlign: 'center', color: colors.muted, padding: 16 },
});
