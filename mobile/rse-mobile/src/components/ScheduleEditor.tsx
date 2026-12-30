import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { createSchedule, Schedule, updateSchedule, UploadedFile } from '../api/schedules';
import { getOrg, Org } from '../api/media';
import { useAuth } from '../auth/AuthContext';
import { describeError } from '../auth/errorMessages';
import { formatBytes } from '../lib/format';
import { uploadFile } from '../lib/upload';
import { formatWeek } from '../lib/week';
import { OptionPicker } from './OptionPicker';
import { Banner, colors, Field, LinkButton, PrimaryButton } from './ui';

const MB = 1024 * 1024;

interface NewFile { uri: string; name: string; mimeType: string; sizeBytes: number; progress: number | null }
type Target = { kind: 'store'; id: string; label: string } | { kind: 'dept'; id: string; label: string };

/**
 * Création (équipe + semaine) ou modification (notes, fichier) d'un planning.
 * Le fichier part d'abord directement vers le stockage (URL signée), l'API ne reçoit que son chemin.
 */
export function ScheduleEditor(
  { week, schedule, onClose, onSaved }: { week: string; schedule?: Schedule; onClose: () => void; onSaved: (s: Schedule) => void },
) {
  const { session } = useAuth();
  const isHr = session!.user.role === 'hr_admin';
  const isDepartmentManager = session!.user.role === 'store_manager' && !!session!.user.departmentId;
  const editing = !!schedule;

  const [org, setOrg] = useState<Org | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [picker, setPicker] = useState(false);
  const [title, setTitle] = useState(schedule?.title ?? '');
  const [notes, setNotes] = useState(schedule?.notes ?? '');
  const [keepExisting, setKeepExisting] = useState(!!schedule?.file);
  const [newFile, setNewFile] = useState<NewFile | null>(null);
  const [publish, setPublish] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (editing) return; // la cible d'un planning existant ne change pas
    getOrg().then(setOrg).catch((e) => setError(describeError(e).message));
  }, [editing]);

  // Une seule liste : "tout le magasin" ou un rayon précis (le manager ne voit que son magasin)
  const options = useMemo(() => {
    if (!org) return [];
    const storeName = (id: string) => org.stores.find((s) => s.id === id)?.name;
    return [
      ...(!isDepartmentManager ? org.stores.map((s) => ({ id: `store:${s.id}`, label: `${s.name} — tout le magasin`, subtitle: 'Personnel sans rayon inclus' })) : []),
      ...org.departments.map((d) => ({ id: `dept:${d.id}`, label: d.name, subtitle: storeName(d.storeId) })),
    ];
  }, [org, isDepartmentManager]);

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

  async function pickPdf() {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled) return;
    const a = res.assets[0];
    const size = await sizeOf(a.uri, a.size);
    if (size > 15 * MB) return setError('Document trop lourd (15 Mo maximum).');
    setError(null);
    setNewFile({ uri: a.uri, name: a.name, mimeType: 'application/pdf', sizeBytes: size, progress: null });
  }

  async function pickPhoto() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled) return;
    const a = res.assets[0];
    // Photo d'un planning papier : on garde une bonne lisibilité (1800 px) en réduisant le poids
    const out = await ImageManipulator.manipulateAsync(
      a.uri, a.width > 1800 ? [{ resize: { width: 1800 } }] : [], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
    );
    setError(null);
    setNewFile({ uri: out.uri, name: 'Photo du planning', mimeType: 'image/jpeg', sizeBytes: await sizeOf(out.uri), progress: null });
  }

  async function save() {
    if (saving) return;
    if (!editing && !target) return setError('Choisissez l’équipe concernée.');
    const hasFile = !!newFile || keepExisting;
    if (publish && !notes.trim() && !hasFile) return setError('Ajoutez un fichier ou une note avant de publier.');

    setSaving(true);
    setError(null);
    try {
      let uploaded: UploadedFile | undefined;
      if (newFile) {
        const r = await uploadFile(newFile, (p) => setNewFile((f) => (f ? { ...f, progress: p } : f)));
        uploaded = { storagePath: r.storagePath, mimeType: newFile.mimeType, sizeBytes: newFile.sizeBytes };
      }
      const saved = editing
        ? await updateSchedule(schedule!.id, {
            title: title.trim() || null,
            notes: notes.trim() || null,
            // fichier inchangé : on n'envoie rien ; remplacé : le nouveau ; retiré : null
            ...(newFile ? { file: uploaded } : !keepExisting && schedule!.file ? { file: null } : {}),
          })
        : await createSchedule({
            weekStart: week,
            ...(target!.kind === 'dept' ? { departmentId: target!.id } : { storeId: target!.id }),
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
            ...(uploaded ? { file: uploaded } : {}),
            publish,
          });
      onSaved(saved);
    } catch (e) {
      setError(describeError(e).message);
      setNewFile((f) => (f ? { ...f, progress: null } : f));
    } finally {
      setSaving(false);
    }
  }

  const fileLabel = newFile
    ? `${newFile.name} · ${formatBytes(newFile.sizeBytes)}${newFile.progress !== null ? ` · envoi ${Math.round(newFile.progress * 100)} %` : ''}`
    : keepExisting && schedule?.file ? `Fichier actuel · ${formatBytes(schedule.file.sizeBytes)}` : null;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.header}>
          <Text style={s.title} accessibilityRole="header">{editing ? 'Modifier le planning' : 'Nouveau planning'}</Text>
          <LinkButton title="Annuler" onPress={() => !saving && onClose()} />
        </View>
        <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {error && <Banner kind="error" text={error} />}
            <Text style={s.week}>Semaine du {formatWeek(editing ? schedule!.weekStart : week)}</Text>

            <Text style={s.label}>Équipe</Text>
            {editing ? (
              <Text style={s.fixed}>{schedule!.teamName ?? 'Tout le magasin'}{schedule!.storeName ? ` · ${schedule!.storeName}` : ''}</Text>
            ) : (
              <Pressable onPress={() => setPicker(true)} disabled={!org} accessibilityRole="button" style={s.select}>
                <Text style={[s.selectText, !target && { color: colors.muted }]}>{target?.label ?? (org ? 'Choisir une équipe' : 'Chargement…')}</Text>
                <Text style={s.chevron}>▾</Text>
              </Pressable>
            )}

            <Field label="Titre (facultatif)" value={title} onChangeText={setTitle} maxLength={150} editable={!saving} />
            <Text style={s.label}>Notes</Text>
            <TextInput
              value={notes} onChangeText={setNotes} multiline maxLength={5000} editable={!saving}
              placeholder="Ex : Lundi 8h-16h : Awa, Moussa…" placeholderTextColor={colors.muted}
              style={s.textarea} textAlignVertical="top" accessibilityLabel="Notes du planning"
            />

            <Text style={s.label}>Fichier du planning</Text>
            {fileLabel && (
              <View style={s.file}>
                <Text style={s.fileText} numberOfLines={1}>{fileLabel}</Text>
                {!saving && (
                  <Pressable onPress={() => { setNewFile(null); setKeepExisting(false); }} hitSlop={8} accessibilityRole="button">
                    <Text style={s.remove}>Retirer</Text>
                  </Pressable>
                )}
              </View>
            )}
            <View style={s.row}>
              <Pressable onPress={pickPdf} disabled={saving} accessibilityRole="button" style={s.add}><Text style={s.addText}>📄 PDF</Text></Pressable>
              <Pressable onPress={pickPhoto} disabled={saving} accessibilityRole="button" style={s.add}><Text style={s.addText}>📷 Photo</Text></Pressable>
            </View>

            {!editing && (
              <View style={s.toggle}>
                <View style={s.flex}>
                  <Text style={s.toggleLabel}>Publier maintenant</Text>
                  <Text style={s.hint}>L’équipe est prévenue par notification. Sinon : brouillon, visible de vous seul.</Text>
                </View>
                <Switch value={publish} onValueChange={setPublish} disabled={saving} accessibilityLabel="Publier maintenant" accessibilityState={{ checked: publish, disabled: saving }} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={publish ? colors.primary : colors.card} />
              </View>
            )}

            <PrimaryButton title={editing ? 'Enregistrer' : publish ? 'Publier' : 'Enregistrer en brouillon'} onPress={save} loading={saving} />
          </ScrollView>
        </KeyboardAvoidingView>

        {picker && (
          <OptionPicker
            title="Choisir une équipe" options={options} onClose={() => setPicker(false)}
            onSelect={(o) => {
              const [kind, id] = o.id.split(':') as ['store' | 'dept', string];
              setTarget({ kind, id, label: o.label });
              setPicker(false);
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  content: { padding: 16, paddingBottom: 48 },
  week: { fontSize: 16, fontWeight: '700', color: colors.primary, marginBottom: 14 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: 6 },
  fixed: { fontSize: 16, color: colors.muted, marginBottom: 16 },
  select: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14,
    borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, marginBottom: 16,
  },
  selectText: { fontSize: 17, color: colors.text, flex: 1 },
  chevron: { fontSize: 16, color: colors.muted, marginLeft: 8 },
  textarea: {
    minHeight: 130, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card,
    padding: 14, fontSize: 17, color: colors.text, marginBottom: 16,
  },
  file: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
  fileText: { flex: 1, fontSize: 15, color: colors.text },
  remove: { color: colors.danger, fontWeight: '600', paddingLeft: 12 },
  row: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  add: { minHeight: 48, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.infoBg },
  addText: { fontSize: 15, fontWeight: '700', color: colors.info },
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: 56, marginBottom: 8 },
  toggleLabel: { fontSize: 16, fontWeight: '600', color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: 2, paddingRight: 12 },
});
