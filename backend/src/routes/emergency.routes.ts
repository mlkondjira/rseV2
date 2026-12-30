import { Router } from 'express';
import * as ctrl from '../controllers/emergency.controller';
import { requireRoles } from '../middlewares/rbac.middleware';

export const emergencyRoutes = Router();

const managerOrHr = requireRoles('hr_admin', 'store_manager');

// Tout collaborateur peut consulter l'annuaire d'urgence
emergencyRoutes.get('/', ctrl.list);

// Gestion réservée aux managers et RH
emergencyRoutes.post('/', managerOrHr, ctrl.create);
emergencyRoutes.patch('/:id', managerOrHr, ctrl.update);
emergencyRoutes.delete('/:id', managerOrHr, ctrl.remove);
