import { Platform } from 'react-native';
import Constants from 'expo-constants';

function getDefaultApiHost(): string {
  // 1. Navigateur Web
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return window.location.hostname;
    }
    return 'localhost';
  }

  // 2. Détection dynamique via les métadonnées Expo (Expo Go, Metro)
  const candidateUris = [
    Constants.expoConfig?.hostUri,
    (Constants as any).expoGoConfig?.debuggerHost,
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost,
    (Constants as any).manifest?.debuggerHost,
    Constants.linkingUri,
    (Constants as any).experienceUrl,
  ];

  for (const uri of candidateUris) {
    if (!uri || typeof uri !== 'string') continue;
    const match = uri.match(/([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})/);
    if (match && match[1] && match[1] !== '127.0.0.1' && match[1] !== '10.0.2.2') {
      return match[1];
    }
  }

  // Un téléphone physique doit recevoir l'IP du développeur via EXPO_PUBLIC_API_URL.
  return 'localhost';
}

function resolveApiUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl?.trim()) {
    const normalized = envUrl.trim().replace(/\/+$/, '');
    let url: URL;
    try {
      url = new URL(normalized);
    } catch {
      throw new Error('EXPO_PUBLIC_API_URL doit être une URL absolue, par exemple https://api.exemple.fr/api/v1.');
    }
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
      throw new Error('EXPO_PUBLIC_API_URL doit utiliser HTTPS en production.');
    }
    if (process.env.NODE_ENV === 'production' && !url.pathname.replace(/\/+$/, '').endsWith('/api/v1')) {
      throw new Error('EXPO_PUBLIC_API_URL doit se terminer par /api/v1.');
    }
    if (process.env.NODE_ENV === 'production' && /(exemple|votre-domaine|example\.com)/i.test(url.hostname)) {
      throw new Error('Remplacez le domaine d’exemple de EXPO_PUBLIC_API_URL par le domaine réel de votre API.');
    }
    return normalized;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('EXPO_PUBLIC_API_URL est obligatoire pour une compilation de production.');
  }

  const host = getDefaultApiHost();
  const protocol = Platform.OS === 'web' && typeof window !== 'undefined' && window.location.protocol === 'https:'
    ? 'https:'
    : 'http:';
  return `${protocol}//${host}:3000/api/v1`;
}

// Expo : variable EXPO_PUBLIC_API_URL dans .env (ex: https://api.mon-rse.com/api/v1)
export const API_URL = resolveApiUrl();
export const REQUEST_TIMEOUT_MS = 15_000; // réseaux mobiles lents sur le terrain
// Indicatif ajouté aux numéros saisis sans « + » (à adapter à vos clients : +221 Sénégal, +225 Côte d'Ivoire, +33 France…)
export const DEFAULT_COUNTRY_CODE = process.env.EXPO_PUBLIC_DEFAULT_COUNTRY_CODE ?? '+221';
// Temps réel : même hôte que l'API (sans /api/v1), ou EXPO_PUBLIC_SOCKET_URL si différent
export const SOCKET_URL = process.env.EXPO_PUBLIC_SOCKET_URL ?? API_URL.replace(/\/api\/v1\/?$/, '');

