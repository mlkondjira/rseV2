import { Router } from 'express';
import * as eng from '../controllers/engagement.controller';

export const commentRoutes = Router();
commentRoutes.delete('/:id', eng.removeComment); // auteur, RH, ou manager du magasin (vérifié dans le service)
