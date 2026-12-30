import { Router } from 'express';
import * as ctrl from '../controllers/shifts.controller';
import { requireRoles } from '../middlewares/rbac.middleware';
import express from 'express';

export const shiftRoutes = Router();

// Bourse d'échange (placé avant /:id pour éviter les collisions de routes)
shiftRoutes.get('/swaps', ctrl.listSwaps);
shiftRoutes.post('/swaps', ctrl.createSwap);
shiftRoutes.post('/swaps/:id/peer-respond', ctrl.peerRespond);
// La décision finale appartient au manager du magasin. Les RH conservent
// une visibilité de suivi via GET /swaps?scope=managed, sans droit d'action.
shiftRoutes.post('/swaps/:id/decide', requireRoles('store_manager'), ctrl.managerDecide);

// Shifts journaliers
shiftRoutes.get('/', ctrl.listShifts);
shiftRoutes.post('/import', requireRoles('hr_admin', 'store_manager'), express.text({ type: ['text/csv', 'text/plain'], limit: '1mb' }), ctrl.importShifts);
shiftRoutes.post('/', requireRoles('hr_admin', 'store_manager'), ctrl.createShift);
shiftRoutes.patch('/:id', requireRoles('hr_admin', 'store_manager'), ctrl.updateShift);
shiftRoutes.delete('/:id', requireRoles('hr_admin', 'store_manager'), ctrl.deleteShift);
shiftRoutes.post('/:id/acknowledge', ctrl.acknowledgeShift);
