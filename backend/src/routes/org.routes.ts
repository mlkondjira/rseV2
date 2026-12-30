import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import { createDepartment, org } from '../controllers/org.controller';

export const orgRoutes = Router();
orgRoutes.get('/', requireRoles('hr_admin', 'store_manager'), org);
orgRoutes.post('/departments', requireRoles('hr_admin'), createDepartment);
