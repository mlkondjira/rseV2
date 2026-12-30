import { Router } from 'express';
import { requireRoles } from '../middlewares/rbac.middleware';
import { commentLimiter } from '../middlewares/rateLimit.middleware';
import * as ctrl from '../controllers/posts.controller';
import * as eng from '../controllers/engagement.controller';

export const postRoutes = Router(); // monté derrière la chaîne tenant (authenticate, requireTenant, ...)

postRoutes.get('/', ctrl.feed);                                                // fil filtré par scope
postRoutes.post('/', requireRoles('hr_admin', 'store_manager'), ctrl.create);  // publication
postRoutes.get('/:id', ctrl.getOne);
postRoutes.post('/:id/view', ctrl.view);                                       // accusé de lecture passif
postRoutes.post('/:id/acknowledge', ctrl.acknowledge);                         // accusé formel "Lu et approuvé"
postRoutes.get('/:id/stats', requireRoles('hr_admin', 'store_manager'), ctrl.stats); // "Vu par X %"
postRoutes.get('/:id/acknowledgements', requireRoles('hr_admin', 'store_manager'), ctrl.getAcknowledgements); // liste conformité

postRoutes.put('/:id/reaction', eng.react);                                    // poser / changer sa réaction
postRoutes.delete('/:id/reaction', eng.unreact);                               // retirer sa réaction
postRoutes.get('/:id/comments', eng.listComments);
postRoutes.post('/:id/comments', commentLimiter, eng.addComment);

// Sondages éclair (micro-polls)
postRoutes.post('/:id/vote', ctrl.vote);                                       // voter ou changer de vote
postRoutes.get('/:id/poll-results', requireRoles('hr_admin', 'store_manager'), ctrl.pollResults); // résultats détaillés
