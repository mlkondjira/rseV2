import express, { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import * as ctrl from '../controllers/user.controller';
import { importUsersController } from '../controllers/userImport.controller';

export const userRoutes = Router(); // monté derrière la chaîne tenant

// Annuaire : tous les rôles, cloisonné par rôle dans le service (à déclarer AVANT /:id)
userRoutes.get('/directory', ctrl.directory);

// Lecture : Admin RH voit tout, Manager voit son périmètre (magasin ou rayon)
const hrOrManager = requireRoles('hr_admin', 'store_manager');

// Gestion des comptes : Admin RH uniquement
const hr = requireRoles('hr_admin');

// Import CSV : le parseur texte n'est monté que sur cette route (le reste de l'API reste limité à 100 ko de JSON)
userRoutes.post('/import', hr, express.text({ type: ['text/csv', 'text/plain'], limit: '1mb' }), importUsersController);

userRoutes.get('/', hrOrManager, ctrl.list);
userRoutes.post('/', hr, ctrl.create);
userRoutes.get('/:id', hr, ctrl.getOne);
userRoutes.patch('/:id', hr, ctrl.update);
userRoutes.patch('/:id/status', hr, ctrl.setStatus);          // active | suspended | offboarded
userRoutes.post('/:id/reset-password', hr, ctrl.resetPassword);
userRoutes.post('/:id/unlock', hr, ctrl.unlock);
