import { AppError } from './errors';

// Curseur de pagination keyset (horodatage + id). Les valeurs sont injectées dans un filtre PostgREST (.or) :
// validation stricte par regex pour exclure toute injection.
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const encodeCursor = (ts: string, id: string) => Buffer.from(`${ts}|${id}`).toString('base64url');

export function decodeCursor(cursor: string): { ts: string; id: string } {
  const [ts, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (!ts || !id || !TS_RE.test(ts) || !UUID_RE.test(id)) {
    throw new AppError(400, 'INVALID_CURSOR', 'Curseur invalide.');
  }
  return { ts, id };
}
