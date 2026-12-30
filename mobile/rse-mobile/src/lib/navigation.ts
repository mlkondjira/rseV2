import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * Intercepte le bouton Retour matériel Android quand un écran superposé est ouvert.
 * Retourne `true` si l'action a été consommée (empêche la fermeture de l'app).
 */
export function useAndroidBack(active: boolean, onBack: () => void) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [active, onBack]);
}

/**
 * Synchronise une vue active avec le hash URL sur le Web pour supporter
 * les boutons Précédent/Suivant du navigateur sans dépendance native.
 */
export function useWebHashSync(activeRoute: string | null, onRouteChange: (route: string | null) => void) {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const nextHash = activeRoute ? `#${activeRoute}` : '';
    if (window.location.hash !== nextHash) {
      if (nextHash) window.history.pushState(null, '', nextHash);
      else if (window.location.hash) window.history.pushState(null, '', window.location.pathname + window.location.search);
    }
  }, [activeRoute]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleHash = () => {
      const raw = window.location.hash.replace(/^#/, '').trim();
      onRouteChange(raw || null);
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    window.addEventListener('popstate', handleHash);
    return () => {
      window.removeEventListener('hashchange', handleHash);
      window.removeEventListener('popstate', handleHash);
    };
  }, [onRouteChange]);
}
