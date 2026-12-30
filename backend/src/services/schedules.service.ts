import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { mondayOf, todayIso } from '../utils/week';
import { audit } from './audit.service';
import { notifySchedulePublished } from './push.service';
import type { AuthContext } from '../types/roles';
import type { CreateScheduleInput, ListSchedulesQuery, UpdateScheduleInput } from '../validators/schedule.validator';

const MEDIA_BUCKET = 'post-media'; // même bucket privé que les publications
const SELECT =
  'id, week_start, store_id, department_id, title, notes, file_path, file_mime, file_size_bytes, status, published_at, updated_at, store:stores(name), department:departments(name)';

interface Row {
  id: string; week_start: string; store_id: string; department_id: string | null; title: string | null; notes: string | null;
  file_path: string | null; file_mime: string | null; file_size_bytes: number | null;
  status: 'draft' | 'published'; published_at: string | null; updated_at: string;
  store: { name: string } | null; department: { name: string } | null;
}

const internal = (error: unknown): never => {
  console.error(error);
  throw new AppError(500, 'INTERNAL', 'Erreur interne.');
};

/** Erreurs de contraintes SQL => erreurs API claires. */
function mapWriteError(error: { code?: string; message?: string }): never {
  if (error.code === '23505') throw new AppError(409, 'SCHEDULE_EXISTS', 'Un planning existe déjà pour cette équipe et cette semaine.');
  if (error.code === '23514' && error.message?.includes('schedules_has_content')) {
    throw new AppError(400, 'SCHEDULE_EMPTY', 'Ajoutez un fichier ou une note avant de publier.');
  }
  return internal(error);
}

/** Admin RH : tous les magasins · Manager : uniquement le sien. */
const canManage = (auth: AuthContext, storeId: string) =>
  auth.role === 'hr_admin' || (auth.role === 'store_manager' && !!auth.storeId && auth.storeId === storeId);

const canManageSchedule = (auth: AuthContext, storeId: string, departmentId: string | null) =>
  canManage(auth, storeId) && (auth.role !== 'store_manager' || !auth.departmentId || auth.departmentId === departmentId);

/** URLs signées temporaires (le bucket reste privé). */
async function toDtos(rows: Row[]) {
  const paths = rows.flatMap((r) => (r.file_path ? [r.file_path] : []));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data } = await supabaseAdmin.storage.from(MEDIA_BUCKET).createSignedUrls(paths, 3600);
    data?.forEach((d) => d.path && d.signedUrl && urls.set(d.path, d.signedUrl));
  }
  return rows.map((r) => ({
    id: r.id, weekStart: r.week_start, storeId: r.store_id, departmentId: r.department_id,
    storeName: r.store?.name ?? null, teamName: r.department?.name ?? null,
    title: r.title, notes: r.notes, status: r.status, publishedAt: r.published_at, updatedAt: r.updated_at,
    file: r.file_path ? { url: urls.get(r.file_path) ?? null, mimeType: r.file_mime!, sizeBytes: r.file_size_bytes! } : null,
  }));
}

/** Les fichiers référencés doivent être dans le dossier de l'entreprise ET exister réellement (upload terminé). */
async function assertFiles(companyId: string, file?: { storagePath: string } | null) {
  if (!file) return;
  if (!file.storagePath.startsWith(`${companyId}/`)) {
    throw new AppError(400, 'INVALID_MEDIA_PATH', 'Chemin de fichier non autorisé.');
  }
  const { data } = await supabaseAdmin.storage.from(MEDIA_BUCKET).createSignedUrls([file.storagePath], 60);
  if (!data || data.some((f) => f.error)) {
    throw new AppError(400, 'MEDIA_NOT_UPLOADED', "Le fichier n'a pas été envoyé correctement. Réessayez.");
  }
}

// ---------------------------------------------------------------------------
// Lecture : même règles que la RLS (le client service_role la contourne, on la réplique)
//  - Employé : plannings PUBLIÉS de son rayon, ou du magasin entier
//  - Manager : tous ceux de son magasin, brouillons compris · Admin RH : toute l'entreprise
// ---------------------------------------------------------------------------
export async function listSchedules(auth: AuthContext, q: ListSchedulesQuery) {
  const week = mondayOf(q.week ?? todayIso());
  const empty = { week, items: [] as Awaited<ReturnType<typeof toDtos>> };

  let query = supabaseAdmin.from('schedules').select(SELECT).eq('company_id', auth.companyId!).eq('week_start', week);

  if (auth.role === 'employee') {
    if (!auth.storeId) return empty;
    const audience = [`and(department_id.is.null,store_id.eq.${auth.storeId})`]; // IDs issus de la base, pas du client
    if (auth.departmentId) audience.push(`department_id.eq.${auth.departmentId}`);
    query = query.eq('status', 'published').or(audience.join(','));
  } else {
    if (auth.role === 'store_manager') {
      if (!auth.storeId) return empty;
      query = query.eq('store_id', auth.storeId);
      if (auth.departmentId) query = query.or(`department_id.eq.${auth.departmentId},department_id.is.null`);
    } else if (q.storeId) {
      query = query.eq('store_id', q.storeId);
    }
    if (q.departmentId) query = query.eq('department_id', q.departmentId);
  }

  const { data, error } = await query.order('store_id').order('department_id', { ascending: true, nullsFirst: true });
  if (error) internal(error);
  return { week, items: await toDtos((data ?? []) as unknown as Row[]) };
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------
export async function createSchedule(auth: AuthContext, input: CreateScheduleInput) {
  const companyId = auth.companyId!;

  // 1. Cible, toujours dans l'entreprise de l'auteur ; le magasin est déduit du rayon
  let storeId: string | null = null;
  let departmentId: string | null = null;
  if (input.departmentId) {
    const { data: dept } = await supabaseAdmin
      .from('departments').select('id, store_id').eq('id', input.departmentId).eq('company_id', companyId).maybeSingle();
    if (!dept) throw new AppError(400, 'INVALID_TARGET', 'Rayon introuvable.');
    if (input.storeId && input.storeId !== dept.store_id) throw new AppError(400, 'INVALID_TARGET', "Ce rayon n'appartient pas à ce magasin.");
    departmentId = dept.id;
    storeId = dept.store_id;
  } else {
    storeId = input.storeId ?? (auth.role === 'store_manager' ? auth.storeId : null);
    if (!storeId) throw new AppError(400, 'INVALID_TARGET', 'storeId requis.');
    const { data: store } = await supabaseAdmin
      .from('stores').select('id').eq('id', storeId).eq('company_id', companyId).maybeSingle();
    if (!store) throw new AppError(400, 'INVALID_TARGET', 'Magasin introuvable.');
  }

  // 2. Droits, puis fichier
  if (!storeId) throw new AppError(400, 'INVALID_TARGET', 'Magasin introuvable.'); // (jamais atteint : garde de typage)
  if (!canManageSchedule(auth, storeId, departmentId)) throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez gérer que les plannings de votre rayon.');
  await assertFiles(companyId, input.file);

  // 3. company_id et auteur viennent de req.auth, jamais du client
  const { data, error } = await supabaseAdmin
    .from('schedules')
    .insert({
      company_id: companyId, store_id: storeId, department_id: departmentId, week_start: input.weekStart,
      title: input.title || null, notes: input.notes || null,
      file_path: input.file?.storagePath ?? null, file_mime: input.file?.mimeType ?? null, file_size_bytes: input.file?.sizeBytes ?? null,
      status: input.publish ? 'published' : 'draft', created_by: auth.userId,
    })
    .select(SELECT).single();
  if (error || !data) return mapWriteError(error ?? {});
  const row = data as unknown as Row;

  await audit({
    companyId, actor: auth, action: 'schedule.created', targetType: 'schedule', targetId: row.id,
    metadata: { weekStart: row.week_start, storeId, departmentId, status: row.status },
  });
  if (row.status === 'published') announce(auth, row);
  return (await toDtos([row]))[0];
}

// ---------------------------------------------------------------------------
// Modification (notes, fichier, publication). La semaine et l'équipe ne changent pas : on supprime et on recrée.
// ---------------------------------------------------------------------------
async function getManaged(auth: AuthContext, id: string): Promise<Row> {
  const { data } = await supabaseAdmin
    .from('schedules').select(SELECT).eq('id', id).eq('company_id', auth.companyId!).maybeSingle();
  const row = data as unknown as Row | null;
  // 404 aussi pour un manager d'un autre magasin : on ne révèle pas l'existence
  if (!row || !canManageSchedule(auth, row.store_id, row.department_id)) throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'Planning introuvable.');
  return row;
}

export async function updateSchedule(auth: AuthContext, id: string, input: UpdateScheduleInput) {
  const companyId = auth.companyId!;
  const before = await getManaged(auth, id);
  if (input.file) await assertFiles(companyId, input.file);

  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) patch.title = input.title || null;
  if (input.notes !== undefined) patch.notes = input.notes || null;
  if (input.file !== undefined) {
    patch.file_path = input.file?.storagePath ?? null;
    patch.file_mime = input.file?.mimeType ?? null;
    patch.file_size_bytes = input.file?.sizeBytes ?? null;
  }
  if (input.status !== undefined) patch.status = input.status; // published_at suit le statut (trigger SQL)

  const { data, error } = await supabaseAdmin
    .from('schedules').update(patch).eq('id', id).eq('company_id', companyId).select(SELECT).single();
  if (error || !data) return mapWriteError(error ?? {});
  const after = data as unknown as Row;

  await audit({
    companyId, actor: auth, action: 'schedule.updated', targetType: 'schedule', targetId: id,
    metadata: {
      weekStart: after.week_start,
      ...(before.status !== after.status && { status: { from: before.status, to: after.status } }),
      ...(input.file !== undefined && { fileChanged: true }),
      ...(input.notes !== undefined && { notesChanged: true }),
    },
  });
  if (before.status !== 'published' && after.status === 'published') announce(auth, after);

  // Ancien fichier remplacé ou retiré : nettoyage du stockage (meilleur effort)
  if (before.file_path && before.file_path !== after.file_path) {
    void supabaseAdmin.storage.from(MEDIA_BUCKET).remove([before.file_path]);
  }
  return (await toDtos([after]))[0];
}

export async function deleteSchedule(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;
  const row = await getManaged(auth, id);
  const { error } = await supabaseAdmin.from('schedules').delete().eq('id', id).eq('company_id', companyId);
  if (error) internal(error);

  await audit({
    companyId, actor: auth, action: 'schedule.deleted', targetType: 'schedule', targetId: id,
    metadata: { weekStart: row.week_start, storeId: row.store_id, departmentId: row.department_id, status: row.status },
  });
  if (row.file_path) void supabaseAdmin.storage.from(MEDIA_BUCKET).remove([row.file_path]);
}

/** Notification push "planning disponible" à l'équipe, en arrière-plan : un échec ne fait jamais échouer l'action. */
function announce(auth: AuthContext, row: Row) {
  void notifySchedulePublished({
    companyId: auth.companyId!, authorId: auth.userId, weekStart: row.week_start,
    storeId: row.store_id, departmentId: row.department_id,
  }).catch((e) => console.error('Échec de la notification de planning', e));
}
