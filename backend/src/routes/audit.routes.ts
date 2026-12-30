import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import { list } from '../controllers/audit.controller';

export const auditRoutes = Router();
auditRoutes.get('/', requireRoles('hr_admin'), list); // lecture seule : aucune route d'écriture ni de suppression
