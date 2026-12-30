import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { login as apiLogin, LoginResponse, verifyOtp as apiVerifyOtp } from '../api/auth';
import { setSessionEndedHandler, setTokenGetter } from '../api/client';
import { clearSession, loadSession, saveCompanyCode, saveSession } from '../lib/secureStorage';
import { clearOfflineSchedule } from '../lib/offlineScheduleCache';
import { clearOfflineFeed } from '../lib/offlineFeedCache';
import { unregisterCurrentDevice } from '../push/push';
import type { Session } from './types';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthValue {
  status: Status;
  session: Session | null;
  notice: string | null; // message affiché sur l'écran de connexion (ex: "accès désactivé")
  clearNotice: () => void;
  signIn: (input: { companyCode: string; employeeNumber: string; password: string }) => Promise<void>;
  signInWithOtp: (input: { companyCode: string; phone: string; code: string }) => Promise<void>;
  signOut: (notice?: string, opts?: { remote?: boolean }) => Promise<void>;
  completePasswordChange: (newToken: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null); // lu par le client API sans re-render
  const signingOut = useRef(false);

  const signOut = useCallback(async (message?: string, opts?: { remote?: boolean }) => {
    if (signingOut.current) return; // évite les boucles (un appel de désinscription qui renverrait un 401)
    signingOut.current = true;
    try {
      // Les horaires personnels en cache ne doivent pas rester sur un téléphone partagé.
      await clearOfflineSchedule();
      await clearOfflineFeed();
      // Désinscrit le téléphone des notifications AVANT d'effacer le token d'accès (téléphones partagés)
      await unregisterCurrentDevice(opts?.remote ?? true);
      tokenRef.current = null;
      setSession(null);
      setNotice(message ?? null);
      setStatus('signedOut');
      await clearSession();
    } finally {
      signingOut.current = false;
    }
  }, []);

  useEffect(() => {
    setTokenGetter(() => tokenRef.current);
    // Offboarding / token révoqué / entreprise suspendue : déconnexion immédiate dès le prochain appel API
    setSessionEndedHandler((code) =>
      signOut(
        code === 'AUTH_ACCOUNT_DISABLED' || code === 'COMPANY_SUSPENDED'
          ? 'Votre accès a été désactivé. Contactez vos RH.'
          : 'Votre session a expiré. Veuillez vous reconnecter.',
        { remote: false }, // session déjà invalide : inutile d'appeler le serveur
      ),
    );

    (async () => {
      const saved = await loadSession(); // restauration silencieuse au lancement de l'app
      if (saved) {
        tokenRef.current = saved.token;
        setSession(saved);
        setStatus('signedIn');
      } else {
        setStatus('signedOut');
      }
    })();
  }, [signOut]);

  /** Ouverture de session commune au mot de passe et au code reçu par téléphone. */
  const startSession = useCallback(async (res: LoginResponse, companyCode: string) => {
    const next: Session = { token: res.accessToken, user: res.user, mustChangePassword: res.mustChangePassword };
    tokenRef.current = next.token;
    await Promise.all([saveSession(next), saveCompanyCode(companyCode)]);
    setNotice(null);
    setSession(next);
    setStatus('signedIn');
  }, []);

  const signIn: AuthValue['signIn'] = useCallback(
    async (input) => startSession(await apiLogin(input), input.companyCode), // lève ApiError : gérée par l'écran
    [startSession],
  );

  const signInWithOtp: AuthValue['signInWithOtp'] = useCallback(
    async (input) => startSession(await apiVerifyOtp(input), input.companyCode),
    [startSession],
  );

  const completePasswordChange = useCallback(async (newToken: string) => {
    // Le serveur a révoqué les anciens tokens : on adopte immédiatement le nouveau
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, token: newToken, mustChangePassword: false };
      tokenRef.current = newToken;
      void saveSession(next);
      return next;
    });
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ status, session, notice, clearNotice: () => setNotice(null), signIn, signInWithOtp, signOut, completePasswordChange }),
    [status, session, notice, signIn, signInWithOtp, signOut, completePasswordChange],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
