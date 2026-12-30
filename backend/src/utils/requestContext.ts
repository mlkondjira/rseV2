import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContext {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

function resolveRequestId(req: Request): string {
  const incoming = req.get('x-request-id')?.trim();
  if (incoming && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming)) return incoming;
  return randomUUID();
}

/**
 * Rend le requestId, l'IP et le user-agent de la requête disponibles partout (logs, journal d'audit)
 * sans les passer de fonction en fonction. À monter AVANT les routes (l'IP réelle suppose `trust proxy`, déjà réglé).
 */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const requestId = resolveRequestId(req);
  res.setHeader('x-request-id', requestId);
  storage.run(
    {
      requestId,
      ip: req.ip ?? null,
      userAgent: (req.get('user-agent') ?? '').slice(0, 300) || null,
    },
    next,
  );
}

export const getRequestContext = () => storage.getStore();
