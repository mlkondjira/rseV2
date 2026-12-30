import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { getOrg, Org } from '../api/media';
import { createPost, FeedScope } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { Banner, colors, Field, LinkButton, PrimaryButton } from '../components/ui';
import { OptionPicker } from '../components/OptionPicker';
import { formatBytes } from '../lib/format';
import { uploadFile } from '../lib/upload';

const MAX_ATTACHMENTS = 5;
const MAX_VIDEO_SEC = 60;
const MB = 1024 * 1024;

type Kind = 'image' | 'video' | 'pdf';
interface Attachment {
  id: string; kind: Kind; uri: string; name: string; mimeType: string; sizeBytes: number; durationSec?: number;
  status: 'pending' | 'uploading' | 'done' | 'error'; progress: number;
  storagePath?: string; // renseigné une fois le fichier envoyé (pas de réenvoi en cas de nouvel essai)
}

const SCOPE_LABEL: Record<FeedScope, string> = { company: 'Toute l’entreprise', store: 'Un magasin', team: 'Un rayon' };
let counter = 0;
const nextId = () => `att-${Date.now()}-${counter++}`;

export function PublishScreen({ onClose, onPublished }: { onClose: () => void; onPublished: (scope: FeedScope) => void }) {
  const { session } = useAuth();
  const user = session!.user;
  const isHr = user.role === 'hr_admin';
  const isDepartmentManager = user.role === 'store_manager' && !!user.departmentId;

  const scopes: FeedScope[] = isHr ? ['company', 'store', 'team'] : isDepartmentManager ? ['team'] : ['store', 'team'];
  const [scope, setScope] = useState<FeedScope>(scopes[0]);
  const [storeId, setStoreId] = useState<string | null>(isHr ? null : user.storeId); // le manager est fixé à son magasin
  const [departmentId, setDepartmentId] = useState<string | null>(isDepartmentManager ? user.departmentId : null);
  const [picker, setPicker] = useState<'store' | 'department' | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [isUrgent, setUrgent] = useState(false);
  const [isPinned, setPinned] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const [org, setOrg] = useState<Org | null>(null);
  const [orgError, setOrgError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOrg = useCallback(async () => {
    setOrgError(null);
    try { setOrg(await getOrg()); } catch (e) { setOrgError(describeError(e).message); }
  }, []);
  useEffect(() => { void loadOrg(); }, [loadOrg]);

  const storeName = org?.stores.find((s) => s.id === storeId)?.name;
  const dept = org?.departments.find((d) => d.id === departmentId);
  const update = (id: string, patch: Partial<Attachment>) =>
    setAttachments((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const dirty = !!(title || body || attachments.length);

  function close() {
    if (submitting) return;
    if (!dirty) return onClose();
    Alert.alert('Abandonner la publication ?', 'Le texte et les fichiers ajoutés seront perdus.', [
      { text: 'Continuer', style: 'cancel' },
      { text: 'Abandonner', style: 'destructive', onPress: onClose },
    ]);
  }

  // ---------------------------------------------------------------- sélection de fichiers
  const room = () => MAX_ATTACHMENTS - attachments.length;
  const add = (a: Omit<Attachment, 'id' | 'status' | 'progress'>) =>
    setAttachments((l) => [...l, { ...a, id: nextId(), status: 'pending', progress: 0 }]);

  async function sizeOf(uri: string, hint?: number | null) {
    if (hint) return hint;
    if (Platform.OS === 'web') {
      try {
        const res = await fetch(uri);
        const blob = await res.blob();
        return blob.size;
      } catch {
        return 0;
      }
    }
    try {
      const info = await FileSystem.getInfoAsync(uri);
      return info.exists && 'size' in info && typeof info.size === 'number' ? info.size : 0;
    } catch {
      return 0;
    }
  }

  async function pickImages() {
    if (room() <= 0) return setError(`Maximum ${MAX_ATTACHMENTS} fichiers par publication.`);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room(), quality: 1,
    });
    if (res.canceled) return;
    setError(null);
    for (const asset of res.assets) {
      // Réduction avant envoi : ~300-500 Ko au lieu de 3-5 Mo (économie de données pour tout le monde)
      const out = await ImageManipulator.manipulateAsync(
        asset.uri, asset.width > 1600 ? [{ resize: { width: 1600 } }] : [],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
      );
      add({ kind: 'image', uri: out.uri, name: 'Photo', mimeType: 'image/jpeg', sizeBytes: await sizeOf(out.uri) });
    }
  }

  async function pickVideo() {
    if (room() <= 0) return setError(`Maximum ${MAX_ATTACHMENTS} fichiers par publication.`);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 0.7 });
    if (res.canceled) return;
    const a = res.assets[0];
    const sec = a.duration ? Math.round(a.duration / 1000) : undefined; // durée en ms
    const size = await sizeOf(a.uri, a.fileSize);
    if (sec && sec > MAX_VIDEO_SEC) return setError(`Vidéo trop longue (${MAX_VIDEO_SEC} secondes maximum).`);
    if (size > 50 * MB) return setError('Vidéo trop lourde (50 Mo maximum).');
    setError(null);
    add({
      kind: 'video', uri: a.uri, name: 'Vidéo', durationSec: sec, sizeBytes: size,
      mimeType: a.mimeType ?? (a.uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4'),
    });
  }

  async function pickPdf() {
    if (room() <= 0) return setError(`Maximum ${MAX_ATTACHMENTS} fichiers par publication.`);
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled) return;
    const a = res.assets[0];
    const size = await sizeOf(a.uri, a.size);
    if (size > 15 * MB) return setError('Document trop lourd (15 Mo maximum).');
    setError(null);
    add({ kind: 'pdf', uri: a.uri, name: a.name, mimeType: 'application/pdf', sizeBytes: size });
  }

  // ---------------------------------------------------------------- publication
  function validate(): string | null {
    if (!title.trim() && !body.trim() && attachments.length === 0) return 'Ajoutez un texte ou un fichier.';
    if (scope === 'store' && !storeId) return 'Choisissez le magasin concerné.';
    if (scope === 'team' && !departmentId) return 'Choisissez le rayon concerné.';
    return null;
  }

  async function submit() {
    if (submitting) return;
    const problem = validate();
    if (problem) return setError(problem);

    setSubmitting(true);
    setError(null);
    try {
      // 1. Envoi des fichiers UN PAR UN (réseau faible, mémoire) ; ceux déjà envoyés ne sont pas renvoyés
      const uploaded = new Map<string, { type: Kind; storagePath: string }>();
      for (const a of attachments) {
        if (a.status === 'done' && a.storagePath) { uploaded.set(a.id, { type: a.kind, storagePath: a.storagePath }); continue; }
        update(a.id, { status: 'uploading', progress: 0 });
        try {
          const r = await uploadFile(a, (p) => update(a.id, { progress: p }));
          uploaded.set(a.id, r);
          update(a.id, { status: 'done', progress: 1, storagePath: r.storagePath });
        } catch (e) {
          update(a.id, { status: 'error' });
          throw e;
        }
      }

      // 2. Création de la publication (company_id / auteur sont déterminés par le serveur)
      await createPost({
        scope,
        ...(scope === 'store' && storeId ? { storeId } : {}),
        ...(scope === 'team' && departmentId ? { departmentId } : {}),
        title: title.trim() || undefined,
        body: body.trim(),
        isUrgent, isPinned, allowComments, requiresAcknowledgement,
        media: attachments.map((a) => ({
          type: uploaded.get(a.id)!.type, storagePath: uploaded.get(a.id)!.storagePath,
          mimeType: a.mimeType, sizeBytes: a.sizeBytes, ...(a.durationSec ? { durationSec: a.durationSec } : {}),
        })),
      });
      onPublished(scope);
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setSubmitting(false);
    }
  }

  const uploading = attachments.filter((a) => a.status !== 'pending' && a.status !== 'done').length > 0;
  const pickerOptions = useMemo(() => {
    if (!org) return [];
    return picker === 'store'
      ? org.stores.map((s) => ({ id: s.id, label: s.name, subtitle: s.code }))
      : org.departments.map((d) => ({ id: d.id, label: d.name, subtitle: org.stores.find((s) => s.id === d.storeId)?.name }));
  }, [org, picker]);

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">Nouvelle publication</Text>
          <LinkButton title="Annuler" onPress={close} />
        </View>

        <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {error && <Banner kind="error" text={error} />}
            {orgError && (
              <>
                <Banner kind="error" text={orgError} />
                <LinkButton title="Recharger les magasins et rayons" onPress={loadOrg} />
              </>
            )}

            <Text style={s.section}>Qui doit voir cette publication ?</Text>
            <View style={s.chips}>
              {scopes.map((sc) => (
                <Pressable
                  key={sc} onPress={() => { setScope(sc); setDepartmentId(isDepartmentManager ? user.departmentId : null); if (isHr) setStoreId(null); }}
                  accessibilityRole="radio" accessibilityState={{ selected: scope === sc }}
                  style={[s.chip, scope === sc && s.chipOn]}
                >
                  <Text style={[s.chipText, scope === sc && s.chipTextOn]}>{SCOPE_LABEL[sc]}</Text>
                </Pressable>
              ))}
            </View>

            {scope === 'store' && (isHr ? (
              <SelectRow label="Magasin" value={storeName} placeholder="Choisir un magasin" loading={!org && !orgError} onPress={() => setPicker('store')} />
            ) : (
              <Text style={s.fixed}>Magasin : {storeName ?? '…'}</Text>
            ))}
            {scope === 'team' && (
              <SelectRow
                label="Rayon" value={dept ? `${dept.name}${org ? ` · ${org.stores.find((x) => x.id === dept.storeId)?.name ?? ''}` : ''}` : undefined}
                placeholder="Choisir un rayon" loading={!org && !orgError} onPress={() => setPicker('department')} disabled={isDepartmentManager}
              />
            )}

            <Field label="Titre (facultatif)" value={title} onChangeText={setTitle} maxLength={150} editable={!submitting} />
            <Text style={s.label}>Message</Text>
            <TextInput
              value={body} onChangeText={setBody} multiline maxLength={5000} editable={!submitting}
              placeholder="Écrivez votre annonce…" placeholderTextColor={colors.muted}
              style={s.textarea} accessibilityLabel="Message" textAlignVertical="top"
            />

            <Text style={s.section}>Fichiers ({attachments.length}/{MAX_ATTACHMENTS})</Text>
            <View style={s.chips}>
              <AddButton label="📷 Photos" onPress={pickImages} disabled={submitting} />
              <AddButton label="🎬 Vidéo" onPress={pickVideo} disabled={submitting} />
              <AddButton label="📄 PDF" onPress={pickPdf} disabled={submitting} />
            </View>
            {attachments.map((a) => (
              <View key={a.id} style={s.attachment}>
                <View style={s.flex}>
                  <Text style={s.attName} numberOfLines={1}>
                    {a.kind === 'image' ? '📷' : a.kind === 'video' ? '🎬' : '📄'} {a.name}
                  </Text>
                  <Text style={[s.attMeta, a.status === 'error' && { color: colors.danger }]}>
                    {formatBytes(a.sizeBytes)} · {a.status === 'pending' ? 'À envoyer' : a.status === 'uploading' ? `Envoi ${Math.round(a.progress * 100)} %` : a.status === 'done' ? 'Envoyé ✓' : 'Échec : réessayez'}
                  </Text>
                </View>
                {a.status !== 'uploading' && !submitting && (
                  <Pressable onPress={() => setAttachments((l) => l.filter((x) => x.id !== a.id))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retirer ce fichier">
                    <Text style={s.remove}>Retirer</Text>
                  </Pressable>
                )}
              </View>
            ))}

            <Text style={s.section}>Options</Text>
            <ToggleRow label="Urgent" hint="Mis en évidence en rouge dans le fil." value={isUrgent} onChange={setUrgent} disabled={submitting} activeColor={colors.danger} />
            <ToggleRow label="Épingler en haut du fil" value={isPinned} onChange={setPinned} disabled={submitting} />
            <ToggleRow label="Autoriser les commentaires" value={allowComments} onChange={setAllowComments} disabled={submitting} />
            <ToggleRow label="🛡️ Consigne obligatoire" hint="Exige un accusé formel « Lu et approuvé » de chaque salarié." value={requiresAcknowledgement} onChange={setRequiresAcknowledgement} disabled={submitting} activeColor={colors.info} />

            <PrimaryButton title={uploading ? 'Envoi des fichiers…' : 'Publier'} onPress={submit} loading={submitting} />
          </ScrollView>
        </KeyboardAvoidingView>

        {picker && (
          <OptionPicker
            title={picker === 'store' ? 'Choisir un magasin' : 'Choisir un rayon'}
            options={pickerOptions}
            onClose={() => setPicker(null)}
            onSelect={(o) => {
              if (picker === 'store') setStoreId(o.id);
              else setDepartmentId(o.id);
              setPicker(null);
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

function SelectRow({ label, value, placeholder, loading, onPress, disabled }: { label: string; value?: string; placeholder: string; loading: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={onPress} disabled={loading || disabled} accessibilityRole="button" accessibilityState={{ disabled: loading || !!disabled }} style={({ pressed }) => [s.select, disabled && { opacity: 0.7 }, pressed && !disabled && s.selectPressed]}>
        {loading ? <ActivityIndicator color={colors.primary} /> : <Text style={[s.selectText, !value && { color: colors.muted }]}>{value ?? placeholder}</Text>}
        <Text style={s.chevron}>▾</Text>
      </Pressable>
    </View>
  );
}

function AddButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={[s.add, disabled && { opacity: 0.5 }]}>
      <Text style={s.addText}>{label}</Text>
    </Pressable>
  );
}

function ToggleRow({ label, hint, value, onChange, disabled, activeColor = colors.primary }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; activeColor?: string }) {
  return (
    <View style={s.toggleRow}>
      <View style={s.flex}>
        <Text style={s.toggleLabel}>{label}</Text>
        {!!hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} accessibilityState={{ checked: value, disabled: !!disabled }} trackColor={{ false: colors.border, true: activeColor }} thumbColor={value ? activeColor : colors.card} />
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  content: { padding: 16, paddingBottom: 48 },
  section: { fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: 10 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.muted },
  chipTextOn: { color: '#fff' },
  fixed: { fontSize: 15, color: colors.muted, marginBottom: 16 },
  select: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14,
    borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card,
  },
  selectPressed: { borderColor: colors.primary, backgroundColor: colors.infoBg },
  selectText: { fontSize: 17, color: colors.text, flex: 1 },
  chevron: { fontSize: 16, color: colors.muted, marginLeft: 8 },
  textarea: {
    minHeight: 140, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card,
    padding: 14, fontSize: 17, color: colors.text, marginBottom: 12,
  },
  add: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.infoBg },
  addText: { fontSize: 15, fontWeight: '700', color: colors.info },
  attachment: {
    flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8, borderRadius: 12,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
  },
  attName: { fontSize: 15, fontWeight: '600', color: colors.text },
  attMeta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  remove: { color: colors.danger, fontWeight: '600', fontSize: 14, paddingLeft: 12 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingVertical: 6 },
  toggleLabel: { fontSize: 16, fontWeight: '600', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 2 },
});
