import { asyncHandler } from '../utils/asyncHandler';
import { createUploadUrl } from '../services/media.service';
import { uploadUrlSchema } from '../validators/media.validator';

export const uploadUrl = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store').status(201).json(await createUploadUrl(req.auth!, uploadUrlSchema.parse(req.body)));
});
