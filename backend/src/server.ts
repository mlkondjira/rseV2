import 'dotenv/config'; // doit être le PREMIER import : config/env.ts lit process.env dès son chargement
import { createServer } from 'http';
import { app } from './app';
import { env } from './config/env';
import { closeRealtime, initRealtime } from './realtime/realtime';
import { getVisiblePost } from './services/posts.service';
import { logger } from './utils/logger';

const httpServer = createServer(app);

// Temps réel (Socket.io) sur le même port. `getVisiblePost` est injecté pour éviter une dépendance circulaire.
initRealtime(httpServer, { canViewPost: getVisiblePost });

httpServer.listen(env.PORT, '0.0.0.0', () => logger.info('API + temps réel démarrés', { host: '0.0.0.0', port: env.PORT, env: env.NODE_ENV }));

// Arrêt propre (déploiement) : on laisse les requêtes en cours se terminer
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    await closeRealtime();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
