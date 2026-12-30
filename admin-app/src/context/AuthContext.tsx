import React, { useCallback, useEffect, useState } from 'react';
import {
  ApiAuth,
  createRealtimeSocket,
  setApiRefreshToken,
  setApiToken,
  setSessionEndedHandler,
  setTokensUpdatedHandler,
} from '../api/client';
import type { AuthUser } from '../types';
import { useToast } from './ToastContext';
import { AuthContext } from './useAuth';

function loadStoredSession(): { token: string | null; refreshToken: string | null; user: AuthUser | null } {
  try {
    const token = localStorage.getItem('rse_token');
    const refreshToken = localStorage.getItem('rse_refresh_token');
    const raw = localStorage.getItem('rse_user');
    const user = raw ? (JSON.parse(raw) as AuthUser) : null;
    if (token && user && ['hr_admin', 'store_manager'].includes(user.role)) {
      setApiToken(token);
      setApiRefreshToken(refreshToken);
      return { token, refreshToken, user };
    }
  } catch {
    // ignore storage errors
  }
  return { token: null, refreshToken: null, user: null };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const initial = loadStoredSession();
  const [token, setToken] = useState<string | null>(initial.token);
  const [refreshToken, setRefreshToken] = useState<string | null>(initial.refreshToken);
  const [user, setUser] = useState<AuthUser | null>(initial.user);
  const { showToast } = useToast();

  const clearSession = useCallback(() => {
    setApiToken(null);
    setApiRefreshToken(null);
    setToken(null);
    setRefreshToken(null);
    setUser(null);
    try {
      localStorage.removeItem('rse_token');
      localStorage.removeItem('rse_refresh_token');
      localStorage.removeItem('rse_user');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setSessionEndedHandler(() => clearSession());
    setTokensUpdatedHandler((nextAccess, nextRefresh) => {
      setToken(nextAccess);
      if (nextRefresh) setRefreshToken(nextRefresh);
      try {
        localStorage.setItem('rse_token', nextAccess);
        if (nextRefresh) localStorage.setItem('rse_refresh_token', nextRefresh);
      } catch {
        // ignore
      }
    });
    return () => {
      setSessionEndedHandler(null);
      setTokensUpdatedHandler(null);
    };
  }, [clearSession]);

  useEffect(() => {
    if (!token) return;
    const socket = createRealtimeSocket(token);
    socket.on('absence:new', () => showToast('Nouveau signalement d’imprévu reçu.', 'warning'));
    socket.on('shift-swap:new', ({ status }: { status?: string }) => {
      showToast(
        status === 'pending_manager'
          ? 'Un échange attend votre validation.'
          : 'Une proposition d’échange a été publiée.',
        'warning',
      );
    });
    socket.on('session:revoked', () => {
      clearSession();
      showToast('Votre session a été révoquée.', 'error');
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token, showToast, clearSession]);

  const login = useCallback(async (companyCode: string, employeeNumber: string, password: string) => {
    const res = await ApiAuth.login(companyCode, employeeNumber, password);
    if (!['hr_admin', 'store_manager'].includes(res.user.role)) {
      throw new Error("Ce panneau est réservé aux Admins RH et Managers. Les employés utilisent l'application mobile.");
    }
    setApiToken(res.token);
    setApiRefreshToken(res.refreshToken ?? null);
    setToken(res.token);
    setRefreshToken(res.refreshToken ?? null);
    setUser(res.user);
    try {
      localStorage.setItem('rse_token', res.token);
      if (res.refreshToken) localStorage.setItem('rse_refresh_token', res.refreshToken);
      localStorage.setItem('rse_user', JSON.stringify(res.user));
    } catch {
      // ignore
    }
  }, []);

  const logout = useCallback(() => {
    const rt = refreshToken;
    clearSession();
    void ApiAuth.logout(rt);
    showToast('Vous avez été déconnecté', 'default');
  }, [clearSession, refreshToken, showToast]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isHrAdmin: user?.role === 'hr_admin',
        isManager: user?.role === 'store_manager',
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
