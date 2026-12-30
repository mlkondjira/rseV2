import { api } from './client';
import type { ReactionType } from './engagement';

export type FeedScope = 'company' | 'store' | 'team'; // Général / Magasin / Rayon

export interface PostMedia {
  id: string;
  type: 'image' | 'video' | 'pdf';
  mimeType: string;
  sizeBytes: number;
  durationSec: number | null;
  url: string | null; // URL signée temporaire (1 h) : un pull-to-refresh en génère de nouvelles
}

export interface Post {
  id: string;
  scope: FeedScope;
  storeId: string | null;
  departmentId: string | null;
  title: string | null;
  body: string;
  isPinned: boolean;
  isUrgent: boolean;
  allowComments: boolean;
  requiresAcknowledgement?: boolean;
  isAcknowledged?: boolean;
  acknowledgementsCount?: number;
  poll?: PostPoll | null;
  publishedAt: string;
  expiresAt: string | null;
  author: { id: string; name: string; jobTitle: string | null; avatarPath: string | null } | null;
  media: PostMedia[];
  reactionCounts: Partial<Record<ReactionType, number>>;
  myReaction: ReactionType | null;
  commentCount: number;
}

export interface PollOption {
  id: string;
  label: string;
  position: number;
  voteCount: number;
  percentage: number;
}

export interface PostPoll {
  id: string;
  question: string;
  expiresAt: string | null;
  isExpired: boolean;
  totalVotes: number;
  myVoteOptionId: string | null;
  options: PollOption[];
}

export interface FeedResponse {
  pinned: Post[];             // uniquement renvoyés avec la 1re page
  items: Post[];
  nextCursor: string | null;
}

export interface ReadStats {
  postId: string;
  audienceCount: number;
  viewedCount: number;
  readPercent: number;
}

// URLSearchParams est incomplet sous React Native : on construit la query à la main
export function getFeed(params: { scope: FeedScope; cursor?: string; limit: number }) {
  const q = [`scope=${params.scope}`, `limit=${params.limit}`];
  if (params.cursor) q.push(`cursor=${encodeURIComponent(params.cursor)}`);
  return api<FeedResponse>(`/posts?${q.join('&')}`);
}

export interface CreatePostPayload {
  scope: FeedScope;
  storeId?: string;
  departmentId?: string;
  title?: string;
  body: string;
  isUrgent: boolean;
  isPinned: boolean;
  allowComments: boolean;
  requiresAcknowledgement?: boolean;
  media: Array<{ type: 'image' | 'video' | 'pdf'; storagePath: string; mimeType: string; sizeBytes: number; durationSec?: number }>;
}
export const createPost = (body: CreatePostPayload) => api<{ id: string }>('/posts', { method: 'POST', body });

export const markViewed = (postId: string) => api<null>(`/posts/${postId}/view`, { method: 'POST' });
export const acknowledgePost = (postId: string) =>
  api<{ ok: boolean; acknowledgedAt: string }>(`/posts/${postId}/acknowledge`, { method: 'POST' });
export const votePoll = (postId: string, optionId: string) =>
  api<{ ok: boolean; votedAt: string }>(`/posts/${postId}/vote`, { method: 'POST', body: { optionId } });
export const getReadStats = (postId: string) => api<ReadStats>(`/posts/${postId}/stats`);

