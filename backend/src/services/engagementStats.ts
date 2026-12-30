import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';

export interface Engagement {
  reactionCounts: Record<string, number>;
  myReaction: string | null;
  commentCount: number;
}
export const EMPTY_ENGAGEMENT: Engagement = { reactionCounts: {}, myReaction: null, commentCount: 0 };

interface Row {
  post_id: string;
  reaction_counts: Record<string, number> | null;
  my_reaction: string | null;
  comment_count: number | string | null;
}

/** Compteurs de plusieurs posts en un seul appel SQL (fonction post_engagement, voir migration 002). */
export async function fetchEngagement(companyId: string, userId: string, postIds: string[]) {
  const out = new Map<string, Engagement>();
  if (postIds.length === 0) return out;

  const { data, error } = await supabaseAdmin.rpc('post_engagement', {
    p_company: companyId, p_user: userId, p_post_ids: postIds,
  });
  if (error) {
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }
  for (const r of (data ?? []) as Row[]) {
    out.set(r.post_id, {
      reactionCounts: r.reaction_counts ?? {},
      myReaction: r.my_reaction,
      commentCount: Number(r.comment_count ?? 0), // count(*) arrive en bigint (string possible)
    });
  }
  return out;
}
