import { API_URL, REQUEST_TIMEOUT_MS } from '../config';

/** Erreur normalisée : `code` correspond aux codes machine renvoyés par l'API Node. */
export class ApiError extends Error {
  constructor(
    public readonly status: number, // 0 = pas de réponse du serveur
    public readonly code: string,   // ex: AUTH_INVALID_CREDENTIALS, NETWORK, TIMEOUT
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

// Codes qui signifient "cette session est terminée" => déconnexion automatique
const SESSION_ENDED = new Set([
  'AUTH_MISSING_TOKEN', 'AUTH_INVALID_TOKEN', 'AUTH_TOKEN_REVOKED', 'AUTH_ACCOUNT_DISABLED', 'COMPANY_SUSPENDED',
]);

let getToken: () => string | null = () => null;
let onSessionEnded: ((code: string) => void) | null = null;
export const setTokenGetter = (fn: () => string | null) => { getToken = fn; };
export const getAccessToken = () => getToken(); // lu aussi par la connexion temps réel
export const setSessionEndedHandler = (fn: (code: string) => void) => { onSessionEnded = fn; };

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean; // false pour /auth/login
}

export async function api<T>(path: string, { method = 'GET', body, auth = true }: Options = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const token = auth ? getToken() : null;
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    let json: any = null;
    try {
      const text = await res.text();
      json = text ? JSON.parse(text) : null;
    } catch {
      /* réponse non-JSON (ex: page d'erreur d'un proxy) */
    }

    if (!res.ok) {
      const code: string = json?.error?.code ?? `HTTP_${res.status}`;
      // Uniquement pour les appels authentifiés : sur /auth/login, AUTH_ACCOUNT_DISABLED s'affiche dans le formulaire
      if (auth && res.status >= 400 && SESSION_ENDED.has(code)) onSessionEnded?.(code);
      throw new ApiError(res.status, code, json?.error?.message ?? 'Erreur serveur', json?.error?.details);
    }
    return json as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // fetch lève une TypeError sans réponse (hors-ligne, DNS, serveur injoignable)
    if ((e as Error)?.name === 'AbortError') throw new ApiError(0, 'TIMEOUT', 'Délai dépassé');
    throw new ApiError(0, 'NETWORK', 'Réseau indisponible');
  } finally {
    clearTimeout(timer);
  }
}
