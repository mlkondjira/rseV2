import { env } from '../config/env';
import { getRequestContext } from './requestContext';

type Level = 'debug' | 'info' | 'warn' | 'error';

function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return {
      name: err.name,
      message: err.message,
      ...(env.NODE_ENV !== 'production' && err.stack ? { stack: err.stack } : {}),
    };
  }
  return { message: String(err) };
}

function log(level: Level, message: string, meta?: Record<string, unknown>) {
  const ctx = getRequestContext();
  const payload: Record<string, unknown> = {
    level,
    time: new Date().toISOString(),
    msg: message,
    ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
    ...meta,
  };

  if (payload.err !== undefined) {
    payload.err = serializeError(payload.err);
  }

  const output = env.NODE_ENV === 'production'
    ? JSON.stringify(payload)
    : `[${level.toUpperCase()}] ${payload.requestId ? `(${String(payload.requestId).slice(0, 8)}) ` : ''}${message}${meta ? ` ${JSON.stringify(payload)}` : ''}`;

  if (level === 'error') console.error(output);
  else if (level === 'warn') console.warn(output);
  else console.log(output);
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => log('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => log('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => log('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => log('error', message, meta),
};
