import { Router } from 'express';
import { commentLimiter } from '../middlewares/rateLimit.middleware';
import * as ctrl from '../controllers/devices.controller';

export const deviceRoutes = Router();

deviceRoutes.post('/', ctrl.register);                              // à chaque lancement + rotation du jeton
deviceRoutes.post('/unregister', ctrl.unregister);                  // POST (et non DELETE) : certains proxys suppriment le corps d'un DELETE
deviceRoutes.post('/test', commentLimiter, ctrl.test);              // notification de test vers ses propres appareils
