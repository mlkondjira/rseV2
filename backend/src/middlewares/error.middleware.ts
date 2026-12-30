import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
    });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Données invalides.', details: err.flatten() } });
  }
  logger.error('Erreur serveur non gérée', { method: req.method, path: req.originalUrl, err });
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Erreur interne.' } });
};
