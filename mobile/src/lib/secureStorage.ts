import * as SecureStore from 'expo-secure-store';
import type { Session } from '../auth/types';

/**
 * Le token JWT va dans le Keychain (iOS) / Keystore (Android), JAMAIS dans AsyncStorage.
 * Si vous utilisez React Native "nu", remplacez ce fichier par react-native-keychain :
 * le reste de l'app ne dépend que de ces 4 fonctions.
 */
const SESSION_KEY = 'rse.session';
const COMPANY_KEY = 'rse.companyCode';

export async function saveSession(session: Session): Promise<void> {
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    });
  } catch {
    // Stockage indisponible : l'utilisateur devra se reconnecter au prochain lancement
  }
}

export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    /* rien à faire */
  }
}

// Le code entreprise n'est pas secret : on le mémorise pour ne pas le retaper (pas le matricule : téléphones partagés)
export async function saveCompanyCode(code: string): Promise<void> {
  try { await SecureStore.setItemAsync(COMPANY_KEY, code); } catch { /* ignoré */ }
}
export async function loadCompanyCode(): Promise<string | null> {
  try { return await SecureStore.getItemAsync(COMPANY_KEY); } catch { return null; }
}
