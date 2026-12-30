import { Platform } from 'react-native';

function getDefaultApiHost(): string {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return window.location.hostname;
    }
    return 'localhost';
  }
  if (Platform.OS === 'android') {
    return '10.0.2.2';
  }
  return 'localhost';
}

function resolveApiUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && !envUrl.includes('votre-domaine.com')) {
    return envUrl;
  }
  const host = getDefaultApiHost();
  return `http://${host}:3000/api/v1`;
}

export const API_URL = resolveApiUrl();
export const REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_COUNTRY_CODE = process.env.EXPO_PUBLIC_DEFAULT_COUNTRY_CODE ?? '+221';
export const SOCKET_URL = process.env.EXPO_PUBLIC_SOCKET_URL ?? API_URL.replace(/\/api\/v1\/?$/, '');

