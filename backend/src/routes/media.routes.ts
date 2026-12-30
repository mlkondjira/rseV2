import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import { uploadUrl } from '../controllers/media.controller';

export const mediaRoutes = Router();
mediaRoutes.post('/upload-url', requireRoles('hr_admin', 'store_manager'), uploadUrl);
