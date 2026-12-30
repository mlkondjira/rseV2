import { api } from './client';

export type ReactionType = 'like' | 'love' | 'clap' | 'wow' | 'sad';

export const REACTIONS: Array<{ type: ReactionType; emoji: string; label: string }> = [
  { type: 'like', emoji: '👍', label: 'J’aime' },
  { type: 'love', emoji: '❤️', label: 'J’adore' },
  { type: 'clap', emoji: '👏', label: 'Bravo' },
  { type: 'wow', emoji: '😮', label: 'Wow' },
  { type: 'sad', emoji: '😢', label: 'Triste' },
];

export interface Engagement {
  postId: string;
  reactionCounts: Partial<Record<ReactionType, number>>;
  myReaction: ReactionType | null;
  commentCount: number;
}

export interface Comment {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string; jobTitle: string | null } | null;
  canDelete: boolean; // calculé par le serveur (auteur, RH, manager du magasin)
}

export interface CommentsPage {
  items: Comment[];
  nextCursor: string | null;
  commentsOpen: boolean;
}

export const setReaction = (postId: string, type: ReactionType) =>
  api<Engagement>(`/posts/${postId}/reaction`, { method: 'PUT', body: { type } });
export const clearReaction = (postId: string) =>
  api<Engagement>(`/posts/${postId}/reaction`, { method: 'DELETE' });

export const listComments = (postId: string, cursor?: string) =>
  api<CommentsPage>(`/posts/${postId}/comments?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
export const createComment = (postId: string, body: string) =>
  api<Comment>(`/posts/${postId}/comments`, { method: 'POST', body: { body } });
export const deleteComment = (commentId: string) => api<null>(`/comments/${commentId}`, { method: 'DELETE' });
