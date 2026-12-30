import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import * as ctrl from '../controllers/schedules.controller';

export const scheduleRoutes = Router(); // monté derrière la chaîne tenant

scheduleRoutes.get('/', ctrl.list);   // chacun voit ce que son rôle lui permet (voir le service)

const manage = requireRoles('hr_admin', 'store_manager');
scheduleRoutes.post('/', manage, ctrl.create);
scheduleRoutes.patch('/:id', manage, ctrl.update);
scheduleRoutes.delete('/:id', manage, ctrl.remove);
