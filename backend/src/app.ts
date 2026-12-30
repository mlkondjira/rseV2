import express from 'express';
import path from 'node:path';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env';
import { router } from './routes';
import { errorHandler } from './middlewares/error.middleware';
import { requestContext } from './utils/requestContext';
import { requestLogger } from './middlewares/requestLogger.middleware';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // derrière un reverse proxy (Render, Railway, Nginx...) : IP réelle pour le rate limiting
app.use(helmet());
const configuredOrigins = env.CORS_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
app.use(cors({
  origin(origin, callback) {
    // Les appels natifs n'envoient pas d'en-tête Origin. En local, le portail peut être servi
    // par un serveur de développement quelconque ; en production, seules les origines déclarées passent.
    if (!origin || env.NODE_ENV !== 'production' || configuredOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
}));
app.use(express.json({ limit: '100kb' })); // les médias passent par Supabase Storage (URL signées), pas par l'API
app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/docs/modele-import-employes.csv', (_req, res, next) => {
  const templatePath = path.resolve(__dirname, '../docs/modele-import-employes.csv');
  res.download(templatePath, 'modele-import-employes.csv', (error) => {
    if (error) next(error);
  });
});
app.get('/docs/modele-import-shifts.csv', (_req, res, next) => {
  const templatePath = path.resolve(__dirname, '../docs/modele-import-shifts.csv');
  res.download(templatePath, 'modele-import-shifts.csv', (error) => {
    if (error) next(error);
  });
});
app.use(requestContext); // IP + user-agent + requestId disponibles pour logs et journal d'audit
app.use(requestLogger);
app.use('/api', router);
app.use(errorHandler);
