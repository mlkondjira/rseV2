import React, { useCallback, useEffect, useState } from 'react';
import { ApiAuth, createRealtimeSocket, setApiToken, setSessionEndedHandler } from '../api/client';
import type { AuthUser } from '../types';
import { useToast } from './ToastContext';
import { AuthContext } from './useAuth';

function loadStoredSession(): { token: string | null; user: AuthUser | null } {
  try {
    const token = localStorage.getItem('rse_token');
    const raw = localStorage.getItem('rse_user');
    const user = raw ? (JSON.parse(raw) as AuthUser) : null;
    if (token && user && ['hr_admin', 'store_manager'].includes(user.role)) {
      setApiToken(token);
      return { token, user };
    }
  } catch {
    // ignore storage errors
  }
  return { token: null, user: null };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const initial = loadStoredSession();
  const [token, setToken] = useState<string | null>(initial.token);
  const [user, setUser] = useState<AuthUser | null>(initial.user);
  const { showToast } = useToast();

  const clearSession = useCallback(() => {
    setApiToken(null);
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem('rse_token');
      localStorage.removeItem('rse_user');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setSessionEndedHandler(() => clearSession());
    return () => setSessionEndedHandler(null);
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
    setToken(res.token);
    setUser(res.user);
    try {
      localStorage.setItem('rse_token', res.token);
      localStorage.setItem('rse_user', JSON.stringify(res.user));
    } catch {
      // ignore
    }
  }, []);

  const logout = useCallback(() => {
    clearSession();
    showToast('Vous avez été déconnecté', 'default');
  }, [clearSession, showToast]);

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
