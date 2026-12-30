import { asyncHandler } from '../utils/asyncHandler';
import * as svc from '../services/engagement.service';
import { idParamSchema } from '../validators/post.validator';
import {
  commentIdParamSchema, createCommentSchema, listCommentsQuerySchema, reactionSchema,
} from '../validators/engagement.validator';

export const react = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await svc.setReaction(req.auth!, id, reactionSchema.parse(req.body).type));
});

export const unreact = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await svc.clearReaction(req.auth!, id));
});

export const listComments = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.json(await svc.listComments(req.auth!, id, listCommentsQuerySchema.parse(req.query)));
});

export const addComment = asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  res.status(201).json(await svc.createComment(req.auth!, id, createCommentSchema.parse(req.body).body));
});

export const removeComment = asyncHandler(async (req, res) => {
  const { id } = commentIdParamSchema.parse(req.params);
  await svc.deleteComment(req.auth!, id);
  res.status(204).end();
});
