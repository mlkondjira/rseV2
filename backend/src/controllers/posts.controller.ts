import { asyncHandler } from '../utils/asyncHandler';
import * as postsService from '../services/posts.service';
import { createPostSchema, feedQuerySchema, idParamSchema } from '../validators/post.validator';
import { votePollSchema } from '../validators/poll.validator';

export const feed = asyncHandler(async (req, res) => {
  res.json(await postsService.getFeed(req.auth!, feedQuerySchema.parse(req.query)));
});

export const getOne = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.getPost(req.auth!, id));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await postsService.createPost(req.auth!, createPostSchema.parse(req.body)));
});

export const view = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await postsService.markViewed(req.auth!, id);
  res.status(204).end();
});

export const stats = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.getReadStats(req.auth!, id));
});

export const acknowledge = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.acknowledgePost(req.auth!, id));
});

export const getAcknowledgements = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.getPostAcknowledgements(req.auth!, id));
});

export const vote = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.votePoll(req.auth!, id, votePollSchema.parse(req.body)));
});

export const pollResults = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await postsService.getPollResults(req.auth!, id));
});
