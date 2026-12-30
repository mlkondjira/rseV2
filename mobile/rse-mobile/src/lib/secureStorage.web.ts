import type { Session } from '../auth/types';

/**
 * Version Web du stockage de session.
 * Utilise localStorage dans le navigateur au lieu du Keychain / Keystore natif.
 */
const SESSION_KEY = 'rse.session';
const COMPANY_KEY = 'rse.companyCode';

export async function saveSession(session: Session): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Quota dépassé ou navigation privée restrictive
  }
}

export async function loadSession(): Promise<Session | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    /* rien à faire */
  }
}

export async function saveCompanyCode(code: string): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(COMPANY_KEY, code);
    }
  } catch {
    /* ignoré */
  }
}

export async function loadCompanyCode(): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(COMPANY_KEY);
    }
    return null;
  } catch {
    return null;
  }
}
