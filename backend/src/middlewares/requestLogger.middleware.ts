import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger';

/**
 * Journalise chaque requête HTTP terminée (méthode, route, statut, durée) avec le requestId courant.
 * Les checks /health sont ignorés pour éviter de polluer les logs en production.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  if (req.path === '/health') return next();

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const meta = {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      userId: req.auth?.userId ?? null,
    };

    if (res.statusCode >= 500) logger.error('HTTP request failed', meta);
    else if (res.statusCode >= 400) logger.warn('HTTP request warning', meta);
    else logger.info('HTTP request', meta);
  });

  next();
}
