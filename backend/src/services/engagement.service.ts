import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { decodeCursor, encodeCursor } from '../utils/cursor';
import { getVisiblePost } from './posts.service';
import { EMPTY_ENGAGEMENT, fetchEngagement } from './engagementStats';
import type { AuthContext } from '../types/roles';
import { audit } from './audit.service';
import { emitCommentDeleted, emitCommentNew, scheduleEngagement } from '../realtime/realtime';
import type { PostRef } from '../realtime/realtime';

type ReactionType = 'like' | 'love' | 'clap' | 'wow' | 'sad';

const internal = (error: unknown): never => {
  console.error(error);
  throw new AppError(500, 'INTERNAL', 'Erreur interne.');
};

const refOf = (companyId: string, post: { id: string; scope: PostRef['scope']; store_id: string | null; department_id: string | null }): PostRef => ({
  companyId, postId: post.id, scope: post.scope, storeId: post.store_id, departmentId: post.department_id,
});

/** Compteurs à jour d'un post : renvoyés après chaque action pour resynchroniser l'app. */
async function getEngagement(auth: AuthContext, postId: string) {
  const map = await fetchEngagement(auth.companyId!, auth.userId, [postId]);
  return { postId, ...(map.get(postId) ?? EMPTY_ENGAGEMENT) };
}

// ---------------------------------------------------------------------------
// Réactions : une par utilisateur et par post (clé primaire post_id + user_id)
// ---------------------------------------------------------------------------
export async function setReaction(auth: AuthContext, postId: string, type: ReactionType) {
  const post = await getVisiblePost(auth, postId); // on ne réagit qu'à ce qu'on a le droit de voir (404 sinon)
  const { error } = await supabaseAdmin
    .from('reactions')
    .upsert(
      { post_id: postId, user_id: auth.userId, company_id: auth.companyId!, type },
      { onConflict: 'post_id,user_id' }, // changer d'emoji = remplacer
    );
  if (error) internal(error);
  scheduleEngagement(refOf(auth.companyId!, post)); // temps réel : compteurs à jour pour tous
  return getEngagement(auth, postId);
}

export async function clearReaction(auth: AuthContext, postId: string) {
  const post = await getVisiblePost(auth, postId);
  const { error } = await supabaseAdmin
    .from('reactions').delete()
    .eq('post_id', postId).eq('user_id', auth.userId).eq('company_id', auth.companyId!);
  if (error) internal(error);
  scheduleEngagement(refOf(auth.companyId!, post));
  return getEngagement(auth, postId);
}

// ---------------------------------------------------------------------------
// Commentaires
// ---------------------------------------------------------------------------
const COMMENT_SELECT = 'id, body, created_at, author_id, author:users(id, first_name, last_name, job_title, store_id, department_id)';

interface CommentRow {
  id: string; body: string; created_at: string; author_id: string;
  author: { id: string; first_name: string; last_name: string; job_title: string | null; store_id: string | null; department_id: string | null } | null;
}

/**
 * Qui peut supprimer un commentaire ?
 *  - son auteur ; l'Admin RH (toute l'entreprise) ;
 *  - un manager, pour les commentaires de SON magasin (auteur du magasin, ou post du magasin).
 */
function canModerate(auth: AuthContext, c: { authorId: string; authorStoreId: string | null; authorDepartmentId: string | null; postStoreId: string | null; postDepartmentId: string | null }) {
  if (c.authorId === auth.userId || auth.role === 'hr_admin') return true;
  if (auth.role !== 'store_manager' || !auth.storeId || (c.authorStoreId !== auth.storeId && c.postStoreId !== auth.storeId)) return false;
  if (!auth.departmentId) return true;
  return c.authorDepartmentId === auth.departmentId || c.postDepartmentId === auth.departmentId;
}

const toDto = (auth: AuthContext, r: CommentRow, post: { store_id: string | null; department_id: string | null }) => ({
  id: r.id,
  body: r.body,
  createdAt: r.created_at,
  author: r.author && {
    id: r.author.id,
    name: `${r.author.first_name} ${r.author.last_name}`,
    jobTitle: r.author.job_title,
  },
  canDelete: canModerate(auth, {
    authorId: r.author_id, authorStoreId: r.author?.store_id ?? null, authorDepartmentId: r.author?.department_id ?? null,
    postStoreId: post.store_id, postDepartmentId: post.department_id,
  }),
});

export async function listComments(auth: AuthContext, postId: string, q: { cursor?: string; limit: number }) {
  const post = await getVisiblePost(auth, postId);

  let query = supabaseAdmin
    .from('comments').select(COMMENT_SELECT)
    .eq('post_id', postId).eq('company_id', auth.companyId!).is('deleted_at', null);
  if (q.cursor) {
    const { ts, id } = decodeCursor(q.cursor);
    query = query.or(`created_at.gt.${ts},and(created_at.eq.${ts},id.gt.${id})`);
  }
  const { data, error } = await query
    .order('created_at', { ascending: true }).order('id', { ascending: true })
    .limit(q.limit + 1);
  if (error) internal(error);

  const rows = (data ?? []) as unknown as CommentRow[];
  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;
  return {
    items: page.map((r) => toDto(auth, r, post)),
    nextCursor: hasMore ? encodeCursor(page[page.length - 1].created_at, page[page.length - 1].id) : null,
    commentsOpen: post.allow_comments,
  };
}

export async function createComment(auth: AuthContext, postId: string, body: string) {
  const post = await getVisiblePost(auth, postId);

  // Commentaires autorisés SI l'entreprise ET la publication les autorisent
  const { data: company } = await supabaseAdmin
    .from('companies').select('allow_comments').eq('id', auth.companyId!).single();
  if (!post.allow_comments || !company?.allow_comments) {
    throw new AppError(403, 'COMMENTS_DISABLED', 'Les commentaires sont désactivés pour cette publication.');
  }

  // company_id et author_id viennent de req.auth, jamais du client
  const { data, error } = await supabaseAdmin
    .from('comments')
    .insert({ company_id: auth.companyId!, post_id: postId, author_id: auth.userId, body })
    .select(COMMENT_SELECT)
    .single();
  if (error || !data) internal(error);
  const created = data as unknown as CommentRow;
  emitCommentNew({ companyId: auth.companyId!, postId, commentId: created.id }); // fenêtres de commentaires ouvertes
  scheduleEngagement(refOf(auth.companyId!, post));                              // compteur sur les cartes
  return toDto(auth, created, post);
}

/** Suppression logique (deleted_at) : on garde la trace pour la modération. */
export async function deleteComment(auth: AuthContext, commentId: string) {
  const companyId = auth.companyId!;
  const { data } = await supabaseAdmin
    .from('comments')
    .select('id, author_id, post_id, author:users(store_id, department_id), post:posts(id, scope, store_id, department_id)')
    .eq('id', commentId).eq('company_id', companyId).is('deleted_at', null)
    .maybeSingle();
  if (!data) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Commentaire introuvable.');

  const row = data as unknown as {
    id: string; author_id: string; post_id: string; author: { store_id: string | null; department_id: string | null } | null;
    post: { id: string; scope: PostRef['scope']; store_id: string | null; department_id: string | null } | null;
  };
  if (!canModerate(auth, {
    authorId: row.author_id, authorStoreId: row.author?.store_id ?? null,
    authorDepartmentId: row.author?.department_id ?? null,
    postStoreId: row.post?.store_id ?? null, postDepartmentId: row.post?.department_id ?? null,
  })) {
    throw new AppError(403, 'FORBIDDEN', "Vous ne pouvez pas supprimer ce commentaire.");
  }

  const { error } = await supabaseAdmin
    .from('comments').update({ deleted_at: new Date().toISOString() })
    .eq('id', commentId).eq('company_id', companyId);
  if (error) internal(error);

  emitCommentDeleted({ companyId, postId: row.post_id, commentId });
  if (row.post) scheduleEngagement(refOf(companyId, row.post));

  // On ne trace que la MODÉRATION (suppression du commentaire d'un autre) : supprimer le sien n'a rien de sensible
  if (row.author_id !== auth.userId) {
    await audit({ companyId, actor: auth, action: 'comment.deleted', targetType: 'comment', targetId: commentId, metadata: { moderation: true } });
  }
}
