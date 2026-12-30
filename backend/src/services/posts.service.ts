import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { canPublish } from '../policies/post.policy';
import type { AuthContext, PostScope } from '../types/roles';
import type { CreatePostInput, FeedQuery } from '../validators/post.validator';
import type { VotePollInput } from '../validators/poll.validator';
import { EMPTY_ENGAGEMENT, fetchEngagement } from './engagementStats';
import { notifyUrgentPost } from './push.service';
import { audit } from './audit.service';
import { emitNewPost } from '../realtime/realtime';

const MEDIA_BUCKET = 'post-media';
const SIGNED_URL_TTL_SEC = 3600;

const POST_SELECT = `id, scope, store_id, department_id, title, body, is_pinned, is_urgent, allow_comments, requires_acknowledgement,
  published_at, expires_at, created_at,
  author:users(id, first_name, last_name, job_title, avatar_path),
  media:post_media(id, type, storage_path, mime_type, size_bytes, duration_sec, position)`;

export interface MediaRow {
  id: string; type: 'image' | 'video' | 'pdf'; storage_path: string; mime_type: string;
  size_bytes: number; duration_sec: number | null; position: number;
}
export interface PostRow {
  id: string; scope: PostScope; store_id: string | null; department_id: string | null;
  title: string | null; body: string; is_pinned: boolean; is_urgent: boolean; allow_comments: boolean;
  requires_acknowledgement: boolean;
  published_at: string; expires_at: string | null; created_at: string;
  author: { id: string; first_name: string; last_name: string; job_title: string | null; avatar_path: string | null } | null;
  media: MediaRow[];
}

// ---------------------------------------------------------------------------
// Types pour les sondages
// ---------------------------------------------------------------------------
export interface PollOptionRow { id: string; label: string; position: number }
export interface PollRow { id: string; question: string; expires_at: string | null; options: PollOptionRow[] }

/**
 * Requête de base de TOUTE lecture de publication.
 * Le client service_role contourne la RLS : on réplique donc ici les règles de visibilité
 *  - tenant : company_id = celui de l'utilisateur authentifié (jamais celui du client)
 *  - publiée, non supprimée, non expirée
 *  - audience : Général / son magasin / son rayon (manager de rayon : son rayon, avec les posts du magasin)
 */
interface PostFilters { pinned?: boolean; scope?: PostScope; storeId?: string; departmentId?: string; q?: string }

function visiblePosts(auth: AuthContext, f: PostFilters = {}) {
  const now = new Date().toISOString();
  let q = supabaseAdmin
    .from('posts')
    .select(POST_SELECT)
    .eq('company_id', auth.companyId!)
    .eq('status', 'published')
    .is('deleted_at', null)
    .lte('published_at', now)
    .or(`expires_at.is.null,expires_at.gt.${now}`);

  if (auth.role !== 'hr_admin') {
    const audience = ['scope.eq.company']; // les IDs viennent de la base (req.auth), pas du client
    if (auth.storeId) {
      audience.push(`and(scope.eq.store,store_id.eq.${auth.storeId})`);
      // Un manager magasin garde la vue sur tous les rayons de son magasin.
      if (auth.role === 'store_manager' && !auth.departmentId) {
        audience.push(`and(scope.eq.team,store_id.eq.${auth.storeId})`);
      }
    }
    if (auth.departmentId) audience.push(`and(scope.eq.team,department_id.eq.${auth.departmentId})`);
    q = q.or(audience.join(','));
  }
  // Filtres demandés par l'app (onglets, épinglés) : toujours EN PLUS des règles de visibilité ci-dessus
  if (f.pinned !== undefined) q = q.eq('is_pinned', f.pinned);
  if (f.scope) q = q.eq('scope', f.scope);
  if (f.storeId) q = q.eq('store_id', f.storeId);
  if (f.departmentId) q = q.eq('department_id', f.departmentId);
  if (f.q) q = q.or(`title.ilike.*${f.q}*,body.ilike.*${f.q}*`);
  return q;
}

// --- Curseur (pagination keyset, stable même si de nouveaux posts arrivent) ---
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encodeCursor = (r: { published_at: string; id: string }) =>
  Buffer.from(`${r.published_at}|${r.id}`).toString('base64url');
function decodeCursor(cursor: string) {
  const [ts, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  // Validation stricte : ces valeurs sont injectées dans un filtre PostgREST (.or)
  if (!ts || !id || !TS_RE.test(ts) || !UUID_RE.test(id)) {
    throw new AppError(400, 'INVALID_CURSOR', 'Curseur invalide.');
  }
  return { ts, id };
}

/** URLs signées temporaires : le bucket reste privé. */
async function toDtos(rows: PostRow[]) {
  const paths = rows.flatMap((r) => r.media.map((m) => m.storage_path));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data } = await supabaseAdmin.storage.from(MEDIA_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL_SEC);
    data?.forEach((d) => d.path && d.signedUrl && urls.set(d.path, d.signedUrl));
  }
  return rows.map((r) => ({
    id: r.id,
    scope: r.scope,
    storeId: r.store_id,
    departmentId: r.department_id,
    title: r.title,
    body: r.body,
    isPinned: r.is_pinned,
    isUrgent: r.is_urgent,
    allowComments: r.allow_comments,
    requiresAcknowledgement: r.requires_acknowledgement ?? false,
    publishedAt: r.published_at,
    expiresAt: r.expires_at,
    author: r.author && {
      id: r.author.id,
      name: `${r.author.first_name} ${r.author.last_name}`,
      jobTitle: r.author.job_title,
      avatarPath: r.author.avatar_path,
    },
    media: [...r.media]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({
        id: m.id, type: m.type, mimeType: m.mime_type, sizeBytes: m.size_bytes,
        durationSec: m.duration_sec, url: urls.get(m.storage_path) ?? null,
      })),
  }));
}

// ---------------------------------------------------------------------------
// Enrichissement Sondages : question, options, nb votes, vote de l'utilisateur
// ---------------------------------------------------------------------------
async function withPolls<T extends { id: string }>(auth: AuthContext, dtos: T[]) {
  const postIds = dtos.map((d) => d.id);
  if (postIds.length === 0) return dtos.map((d) => ({ ...d, poll: null }));

  // 1. Charger les sondages liés à ces posts
  const { data: polls } = await supabaseAdmin
    .from('polls')
    .select('id, post_id, question, expires_at')
    .eq('company_id', auth.companyId!)
    .in('post_id', postIds);

  if (!polls || polls.length === 0) return dtos.map((d) => ({ ...d, poll: null }));

  const pollIds = polls.map((p: any) => p.id);

  // 2. Charger les options + votes en parallèle
  const [{ data: options }, { data: votes }] = await Promise.all([
    supabaseAdmin
      .from('poll_options')
      .select('id, poll_id, label, position')
      .eq('company_id', auth.companyId!)
      .in('poll_id', pollIds)
      .order('position', { ascending: true }),
    supabaseAdmin
      .from('poll_votes')
      .select('poll_id, option_id, user_id')
      .eq('company_id', auth.companyId!)
      .in('poll_id', pollIds),
  ]);

  // 3. Indexer
  const optionsByPoll = new Map<string, any[]>();
  (options || []).forEach((o: any) => {
    const arr = optionsByPoll.get(o.poll_id) || [];
    arr.push(o);
    optionsByPoll.set(o.poll_id, arr);
  });

  const voteCountByOption = new Map<string, number>();
  const totalVotesByPoll = new Map<string, number>();
  const userVoteByPoll = new Map<string, string>(); // pollId -> optionId
  (votes || []).forEach((v: any) => {
    voteCountByOption.set(v.option_id, (voteCountByOption.get(v.option_id) || 0) + 1);
    totalVotesByPoll.set(v.poll_id, (totalVotesByPoll.get(v.poll_id) || 0) + 1);
    if (v.user_id === auth.userId) userVoteByPoll.set(v.poll_id, v.option_id);
  });

  const pollByPostId = new Map<string, any>();
  polls.forEach((p: any) => {
    const opts = (optionsByPoll.get(p.id) || []).map((o: any) => ({
      id: o.id,
      label: o.label,
      position: o.position,
      voteCount: voteCountByOption.get(o.id) || 0,
    }));
    const total = totalVotesByPoll.get(p.id) || 0;
    const isExpired = p.expires_at ? new Date(p.expires_at) < new Date() : false;
    pollByPostId.set(p.post_id, {
      id: p.id,
      question: p.question,
      expiresAt: p.expires_at,
      isExpired,
      totalVotes: total,
      myVoteOptionId: userVoteByPoll.get(p.id) || null,
      options: opts,
    });
  });

  return dtos.map((d) => ({ ...d, poll: pollByPostId.get(d.id) || null }));
}

/** Ajoute réactions, commentaires, accusés de réception et sondages à chaque publication. */
async function withEngagement<T extends { id: string }>(auth: AuthContext, dtos: T[]) {
  const postIds = dtos.map((d) => d.id);
  const acksPromise = postIds.length > 0
    ? supabaseAdmin
        .from('post_acknowledgements')
        .select('post_id, user_id')
        .eq('company_id', auth.companyId!)
        .in('post_id', postIds)
    : Promise.resolve({ data: [] });

  const [stats, acksRes] = await Promise.all([
    fetchEngagement(auth.companyId!, auth.userId, postIds),
    acksPromise,
  ]);

  const ackMap = new Map<string, { count: number; isAcknowledged: boolean }>();
  ((acksRes as any).data || []).forEach((row: { post_id: string; user_id: string }) => {
    const cur = ackMap.get(row.post_id) || { count: 0, isAcknowledged: false };
    cur.count++;
    if (row.user_id === auth.userId) cur.isAcknowledged = true;
    ackMap.set(row.post_id, cur);
  });

  const withAcks = dtos.map((d) => {
    const ack = ackMap.get(d.id) || { count: 0, isAcknowledged: false };
    return {
      ...d,
      ...(stats.get(d.id) ?? EMPTY_ENGAGEMENT),
      isAcknowledged: ack.isAcknowledged,
      acknowledgementsCount: ack.count,
    };
  });

  // Enrichir avec les données de sondage
  return withPolls(auth, withAcks);
}

export async function getFeed(auth: AuthContext, q: FeedQuery) {
  const filters = { scope: q.scope, storeId: q.storeId, departmentId: q.departmentId, q: q.q };

  let query = visiblePosts(auth, { ...filters, pinned: false });
  if (q.cursor) {
    const { ts, id } = decodeCursor(q.cursor);
    query = query.or(`published_at.lt.${ts},and(published_at.eq.${ts},id.lt.${id})`);
  }
  const { data, error } = await query
    .order('published_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(q.limit + 1); // +1 pour savoir s'il y a une page suivante
  if (error) throw new AppError(500, 'INTERNAL', 'Erreur interne.');

  const rows = (data ?? []) as unknown as PostRow[];
  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;

  // Les publications épinglées ne sont renvoyées qu'avec la 1re page
  let pinned: PostRow[] = [];
  if (!q.cursor) {
    const { data: p } = await visiblePosts(auth, { ...filters, pinned: true })
      .order('published_at', { ascending: false })
      .limit(5);
    pinned = (p ?? []) as unknown as PostRow[];
  }

  const [pinnedDtos, items] = await Promise.all([
    toDtos(pinned).then((d) => withEngagement(auth, d)),
    toDtos(page).then((d) => withEngagement(auth, d)),
  ]);
  return { pinned: pinnedDtos, items, nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null };
}

/** 404 volontaire pour "inexistant" ET "non autorisé" : on ne révèle pas l'existence d'un post. */
export async function getVisiblePost(auth: AuthContext, postId: string): Promise<PostRow> {
  const { data } = await visiblePosts(auth).eq('id', postId).maybeSingle();
  if (!data) throw new AppError(404, 'POST_NOT_FOUND', 'Publication introuvable.');
  return data as unknown as PostRow;
}

export async function getPost(auth: AuthContext, postId: string) {
  return (await withEngagement(auth, await toDtos([await getVisiblePost(auth, postId)])))[0];
}

export async function createPost(auth: AuthContext, input: CreatePostInput) {
  const companyId = auth.companyId!; // garanti par requireTenant

  // 1. Résolution et validation de la cible (toujours dans le tenant de l'auteur)
  let storeId: string | null = null;
  let departmentId: string | null = null;

  if (input.scope === 'team') {
    const { data: dept } = await supabaseAdmin
      .from('departments').select('id, store_id')
      .eq('id', input.departmentId!).eq('company_id', companyId).maybeSingle();
    if (!dept) throw new AppError(400, 'INVALID_TARGET', 'Rayon introuvable.');
    departmentId = dept.id;
    storeId = dept.store_id; // le magasin est déduit du rayon : pas d'incohérence possible
  } else if (input.scope === 'store') {
    storeId = input.storeId ?? (auth.role === 'store_manager' ? auth.storeId : null);
    if (!storeId) throw new AppError(400, 'INVALID_TARGET', 'storeId requis.');
    const { data: store } = await supabaseAdmin
      .from('stores').select('id').eq('id', storeId).eq('company_id', companyId).maybeSingle();
    if (!store) throw new AppError(400, 'INVALID_TARGET', 'Magasin introuvable.');
  }

  // 2. Droits de publication (RH : tout ; manager : son magasin uniquement)
  if (!canPublish(auth, { scope: input.scope, storeId, departmentId })) {
    throw new AppError(403, 'FORBIDDEN', "Vous ne pouvez pas publier dans cette zone.");
  }

  // 3. Les fichiers référencés doivent être dans le dossier de l'entreprise (anti cross-tenant)
  if (input.media.some((m) => !m.storagePath.startsWith(`${companyId}/`))) {
    throw new AppError(400, 'INVALID_MEDIA_PATH', 'Chemin de fichier non autorisé.');
  }

  // 3b. Les fichiers doivent exister réellement dans le stockage (upload terminé avec succès)
  if (input.media.length > 0) {
    const { data: signed } = await supabaseAdmin.storage
      .from(MEDIA_BUCKET).createSignedUrls(input.media.map((m) => m.storagePath), 60);
    if (!signed || signed.some((f) => f.error)) {
      throw new AppError(400, 'MEDIA_NOT_UPLOADED', "Un fichier n'a pas été envoyé correctement. Réessayez.");
    }
  }

  // 4. company_id et author_id viennent UNIQUEMENT de req.auth
  const { data: post, error } = await supabaseAdmin
    .from('posts')
    .insert({
      company_id: companyId,
      author_id: auth.userId,
      scope: input.scope,
      store_id: storeId,
      department_id: departmentId,
      title: input.title || null,
      body: input.body,
      is_urgent: input.isUrgent,
      is_pinned: input.isPinned,
      allow_comments: input.allowComments,
      requires_acknowledgement: input.requiresAcknowledgement ?? false,
      expires_at: input.expiresAt ?? null,
    })
    .select('id')
    .single();
  if (error || !post) {
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }

  if (input.media.length > 0) {
    const { error: mediaError } = await supabaseAdmin.from('post_media').insert(
      input.media.map((m, i) => ({
        company_id: companyId, post_id: post.id, type: m.type, storage_path: m.storagePath,
        mime_type: m.mimeType, size_bytes: m.sizeBytes, duration_sec: m.durationSec ?? null, position: i,
      })),
    );
    if (mediaError) {
      await supabaseAdmin.from('posts').delete().eq('id', post.id).eq('company_id', companyId);
      throw new AppError(500, 'INTERNAL', 'Erreur interne.');
    }
  }

  // 5. Sondage éventuel rattaché à la publication
  if (input.poll) {
    const { data: pollRow, error: pollError } = await supabaseAdmin
      .from('polls')
      .insert({
        company_id: companyId,
        post_id: post.id,
        question: input.poll.question,
        expires_at: input.poll.expiresAt ?? null,
      })
      .select('id')
      .single();
    if (pollError || !pollRow) {
      console.error('Poll creation error:', pollError);
      await supabaseAdmin.from('posts').delete().eq('id', post.id).eq('company_id', companyId);
      throw new AppError(500, 'INTERNAL', 'Erreur lors de la création du sondage.');
    }
    const { error: optsError } = await supabaseAdmin.from('poll_options').insert(
      input.poll.options.map((label, i) => ({
        company_id: companyId,
        poll_id: pollRow.id,
        label,
        position: i,
      })),
    );
    if (optsError) {
      console.error('Poll options error:', optsError);
      await supabaseAdmin.from('posts').delete().eq('id', post.id).eq('company_id', companyId);
      throw new AppError(500, 'INTERNAL', 'Erreur lors de la création des options du sondage.');
    }
  }

  await audit({
    companyId, actor: auth, action: 'post.created', targetType: 'post', targetId: post.id as string,
    metadata: { scope: input.scope, storeId, departmentId, urgent: input.isUrgent, pinned: input.isPinned, mediaCount: input.media.length },
  });

  // Temps réel : signal "nouvelle publication" aux apps ouvertes de l'audience (le contenu sera relu via l'API)
  emitNewPost({ companyId, postId: post.id as string, scope: input.scope, storeId, departmentId, authorId: auth.userId });

  // Publication urgente : notification push à l'audience, en arrière-plan (n'allonge pas la réponse
  // et un échec FCM ne fait jamais échouer la publication)
  if (input.isUrgent) {
    void notifyUrgentPost({
      companyId, authorId: auth.userId, postId: post.id as string, scope: input.scope,
      storeId, departmentId, title: input.title, body: input.body,
    }).catch((e) => console.error('Échec de la notification push', e));
  }
  return { id: post.id as string };
}

/** Accusé de lecture : idempotent (clé primaire post_id + user_id). */
export async function markViewed(auth: AuthContext, postId: string) {
  await getVisiblePost(auth, postId); // on ne peut "voir" que ce qu'on a le droit de voir
  const { error } = await supabaseAdmin
    .from('post_views')
    .upsert(
      { post_id: postId, user_id: auth.userId, company_id: auth.companyId! },
      { onConflict: 'post_id,user_id', ignoreDuplicates: true },
    );
  if (error) throw new AppError(500, 'INTERNAL', 'Erreur interne.');
}

/** "Vu par X %" : réservé RH / managers (appliqué par requireRoles dans la route). */
export async function getReadStats(auth: AuthContext, postId: string) {
  const post = await getVisiblePost(auth, postId);
  const companyId = auth.companyId!;

  let audience = supabaseAdmin
    .from('users').select('id', { count: 'exact', head: true })
    .eq('company_id', companyId).eq('status', 'active');
  if (post.scope === 'store') audience = audience.eq('store_id', post.store_id!);
  if (post.scope === 'team') audience = audience.eq('department_id', post.department_id!);
  if (auth.role === 'store_manager' && auth.departmentId) audience = audience.eq('department_id', auth.departmentId);

  let viewedQuery = supabaseAdmin.from('post_views').select('user_id', { count: 'exact', head: true })
    .eq('company_id', companyId).eq('post_id', postId);
  if (auth.role === 'store_manager' && auth.departmentId) {
    const { data: users, error } = await supabaseAdmin.from('users').select('id')
      .eq('company_id', companyId).eq('store_id', auth.storeId!).eq('department_id', auth.departmentId).eq('status', 'active');
    if (error) throw new AppError(500, 'INTERNAL', 'Erreur lors du calcul des statistiques.');
    const ids = (users ?? []).map((u: any) => u.id);
    viewedQuery = ids.length ? viewedQuery.in('user_id', ids) : viewedQuery.eq('user_id', '00000000-0000-0000-0000-000000000000');
  }

  const [{ count: audienceCount }, { count: viewedCount }] = await Promise.all([
    audience,
    viewedQuery,
  ]);

  const total = audienceCount ?? 0;
  const viewed = viewedCount ?? 0;
  return {
    postId,
    audienceCount: total,
    viewedCount: viewed,
    readPercent: total === 0 ? 0 : Math.min(100, Math.round((viewed / total) * 1000) / 10),
  };
}

/** Accuser formellement réception d'une consigne / note obligatoire ("Lu et approuvé"). */
export async function acknowledgePost(auth: AuthContext, postId: string) {
  const post = await getVisiblePost(auth, postId);
  if (!post.requires_acknowledgement) {
    throw new AppError(400, 'NOT_REQUIRED', "Cette publication n'exige pas d'accusé de réception.");
  }

  const { error } = await supabaseAdmin
    .from('post_acknowledgements')
    .upsert(
      { company_id: auth.companyId!, post_id: postId, user_id: auth.userId },
      { onConflict: 'post_id,user_id', ignoreDuplicates: true },
    );

  if (error) {
    console.error('Erreur accusé réception post:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }

  await audit({
    companyId: auth.companyId!,
    actor: auth,
    action: 'post.acknowledged',
    targetType: 'post',
    targetId: postId,
  });

  return { ok: true, acknowledgedAt: new Date().toISOString() };
}

/** Taux de conformité et suivi des signatures : réservé RH et managers. */
export async function getPostAcknowledgements(auth: AuthContext, postId: string) {
  const post = await getVisiblePost(auth, postId);
  const companyId = auth.companyId!;

  if (auth.role !== 'hr_admin' && auth.role !== 'store_manager') {
    throw new AppError(403, 'FORBIDDEN', 'Action réservée aux responsables.');
  }

  // 1. Audience ciblée (salariés actifs concernés)
  let usersQuery = supabaseAdmin
    .from('users')
    .select('id, first_name, last_name, employee_number, store:stores(name), department:departments(name)')
    .eq('company_id', companyId)
    .eq('status', 'active');

  if (post.scope === 'store') usersQuery = usersQuery.eq('store_id', post.store_id!);
  if (post.scope === 'team') usersQuery = usersQuery.eq('department_id', post.department_id!);
  // Les managers peuvent consulter les consignes générales, mais le détail
  // des accusés de réception reste limité aux salariés de leur magasin.
  if (auth.role === 'store_manager') {
    if (!auth.storeId) throw new AppError(403, 'FORBIDDEN', 'Aucun magasin n’est associé à ce compte manager.');
    usersQuery = usersQuery.eq('store_id', auth.storeId);
    if (auth.departmentId) usersQuery = usersQuery.eq('department_id', auth.departmentId);
  }

  const { data: targetUsers, error: uErr } = await usersQuery;
  if (uErr) throw new AppError(500, 'INTERNAL', 'Erreur lors du calcul de conformité.');

  // Ne charger que les signatures correspondant aux salariés réellement
  // visibles dans le périmètre demandé.
  const targetUserIds = (targetUsers || []).map((u: any) => u.id);
  let acks: Array<{ user_id: string; acknowledged_at: string }> = [];
  if (targetUserIds.length) {
    const { data, error } = await supabaseAdmin
      .from('post_acknowledgements')
      .select('user_id, acknowledged_at')
      .eq('company_id', companyId)
      .eq('post_id', postId)
      .in('user_id', targetUserIds);
    if (error) throw new AppError(500, 'INTERNAL', 'Erreur lors du calcul de conformité.');
    acks = data || [];
  }

  const ackMap = new Map((acks || []).map((a: any) => [a.user_id, a.acknowledged_at]));

  const signed: any[] = [];
  const pending: any[] = [];

  (targetUsers || []).forEach((u: any) => {
    const ackDate = ackMap.get(u.id);
    const item = {
      id: u.id,
      firstName: u.first_name,
      lastName: u.last_name,
      employeeNumber: u.employee_number,
      storeName: u.store?.name || null,
      deptName: u.department?.name || null,
      acknowledgedAt: ackDate || null,
    };
    if (ackDate) {
      signed.push(item);
    } else {
      pending.push(item);
    }
  });

  const total = targetUsers?.length || 0;
  const complianceRate = total === 0 ? 100 : Math.round((signed.length / total) * 100);

  return {
    postId,
    postTitle: post.title,
    requiresAcknowledgement: post.requires_acknowledgement,
    totalAudience: total,
    signedCount: signed.length,
    pendingCount: pending.length,
    complianceRate,
    signed,
    pending,
  };
}

// ---------------------------------------------------------------------------
// Sondages éclair : voter et consulter les résultats
// ---------------------------------------------------------------------------

/** Vote (ou changement de vote) sur un sondage éclair rattaché à une publication. */
export async function votePoll(auth: AuthContext, postId: string, input: VotePollInput) {
  const post = await getVisiblePost(auth, postId);
  const companyId = auth.companyId!;

  // Charger le sondage
  const { data: poll } = await supabaseAdmin
    .from('polls')
    .select('id, expires_at')
    .eq('company_id', companyId)
    .eq('post_id', postId)
    .maybeSingle();

  if (!poll) throw new AppError(404, 'POLL_NOT_FOUND', 'Aucun sondage sur cette publication.');

  // Vérifier l'expiration
  if (poll.expires_at && new Date(poll.expires_at) < new Date()) {
    throw new AppError(400, 'POLL_EXPIRED', 'Ce sondage est terminé.');
  }

  // Vérifier que l'option appartient bien à ce sondage
  const { data: option } = await supabaseAdmin
    .from('poll_options')
    .select('id')
    .eq('id', input.optionId)
    .eq('poll_id', poll.id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!option) throw new AppError(400, 'INVALID_OPTION', 'Option de vote invalide.');

  // Supprimer un éventuel vote précédent (changement de vote)
  await supabaseAdmin
    .from('poll_votes')
    .delete()
    .eq('poll_id', poll.id)
    .eq('user_id', auth.userId)
    .eq('company_id', companyId);

  // Insérer le nouveau vote
  const { error } = await supabaseAdmin
    .from('poll_votes')
    .insert({
      company_id: companyId,
      poll_id: poll.id,
      option_id: input.optionId,
      user_id: auth.userId,
    });

  if (error) {
    console.error('Erreur vote sondage:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de l\'enregistrement du vote.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'poll.voted',
    targetType: 'poll',
    targetId: poll.id,
    metadata: { postId, optionId: input.optionId },
  });

  return { ok: true, votedAt: new Date().toISOString() };
}

/** Résultats détaillés d'un sondage : réservé RH et managers. */
export async function getPollResults(auth: AuthContext, postId: string) {
  const post = await getVisiblePost(auth, postId);
  const companyId = auth.companyId!;

  if (auth.role !== 'hr_admin' && auth.role !== 'store_manager') {
    throw new AppError(403, 'FORBIDDEN', 'Action réservée aux responsables.');
  }

  const { data: poll } = await supabaseAdmin
    .from('polls')
    .select('id, question, expires_at')
    .eq('company_id', companyId)
    .eq('post_id', postId)
    .maybeSingle();

  if (!poll) throw new AppError(404, 'POLL_NOT_FOUND', 'Aucun sondage sur cette publication.');

  const [{ data: options }, { data: votes }] = await Promise.all([
    supabaseAdmin
      .from('poll_options')
      .select('id, label, position')
      .eq('poll_id', poll.id)
      .eq('company_id', companyId)
      .order('position', { ascending: true }),
    supabaseAdmin
      .from('poll_votes')
      .select('option_id, user_id, created_at, user:users!poll_votes_user_id_company_id_fkey(first_name, last_name, department_id, store_id)')
      .eq('poll_id', poll.id)
      .eq('company_id', companyId),
  ]);

  const scopedVotes = auth.role === 'store_manager' && auth.departmentId
    ? (votes || []).filter((v: any) => v.user?.store_id === auth.storeId && v.user?.department_id === auth.departmentId)
    : votes || [];
  const voteCountByOption = new Map<string, number>();
  const votersByOption = new Map<string, any[]>();
  scopedVotes.forEach((v: any) => {
    voteCountByOption.set(v.option_id, (voteCountByOption.get(v.option_id) || 0) + 1);
    const arr = votersByOption.get(v.option_id) || [];
    arr.push({
      userId: v.user_id,
      name: v.user ? `${v.user.first_name} ${v.user.last_name}` : '—',
      votedAt: v.created_at,
    });
    votersByOption.set(v.option_id, arr);
  });

  const totalVotes = scopedVotes.length;

  return {
    postId,
    postTitle: post.title,
    pollId: poll.id,
    question: poll.question,
    expiresAt: poll.expires_at,
    isExpired: poll.expires_at ? new Date(poll.expires_at) < new Date() : false,
    totalVotes,
    options: (options || []).map((o: any) => ({
      id: o.id,
      label: o.label,
      position: o.position,
      voteCount: voteCountByOption.get(o.id) || 0,
      percentage: totalVotes === 0 ? 0 : Math.round(((voteCountByOption.get(o.id) || 0) / totalVotes) * 100),
      voters: votersByOption.get(o.id) || [],
    })),
  };
}
