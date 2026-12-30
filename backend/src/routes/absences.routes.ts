import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import * as ctrl from '../controllers/absences.controller';

export const absenceRoutes = Router();

// Tout employé authentifié peut voir ses absences et déclarer un imprévu
absenceRoutes.get('/', ctrl.list);
absenceRoutes.post('/', ctrl.create);

// Prise en compte et validation réservées aux managers de magasin et aux RH
absenceRoutes.patch('/:id/status', requireRoles('hr_admin', 'store_manager'), ctrl.updateStatus);
