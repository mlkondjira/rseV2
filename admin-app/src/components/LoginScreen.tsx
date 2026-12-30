import React, { useState } from 'react';
import { ApiError } from '../api/client';
import { useAuth } from '../context/useAuth';

const ERROR_MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: 'Code entreprise, matricule ou mot de passe incorrect.',
  AUTH_LOCKED: 'Compte bloqué temporairement. Réessayez dans 15 minutes.',
  AUTH_ACCOUNT_DISABLED: "Votre accès n'est plus actif. Contactez vos RH.",
  COMPANY_SUSPENDED: "L'accès de votre entreprise est suspendu.",
  RATE_LIMITED: 'Trop de tentatives. Patientez quelques minutes.',
};

export function LoginScreen() {
  const { login } = useAuth();
  const [company, setCompany] = useState('');
  const [employee, setEmployee] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!company.trim() || !employee.trim() || !password) {
      setError('Tous les champs sont obligatoires.');
      return;
    }
    setLoading(true);
    try {
      await login(company.trim(), employee.trim(), password);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(ERROR_MESSAGES[err.code] ?? err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Erreur de connexion.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-logo">
          <div className="logo-icon">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="8" fill="url(#lg1)" />
              <path d="M8 10h16M8 16h10M8 22h13" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
              <defs>
                <linearGradient id="lg1" x1="0" y1="0" x2="32" y2="32">
                  <stop offset="0%" stopColor="#175cd3" />
                  <stop offset="100%" stopColor="#0e9384" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <span className="logo-text">RSE Admin</span>
        </div>
        <h1 className="login-title">Connexion</h1>
        <p className="login-subtitle">Réservé aux administrateurs RH et responsables de magasin</p>
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label className="form-label">Code entreprise</label>
            <input
              type="text"
              className="form-input"
              placeholder="ex : DEMO"
              autoComplete="organization"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Matricule</label>
            <input
              type="text"
              className="form-input"
              placeholder="ex : RH001"
              autoComplete="username"
              value={employee}
              onChange={(e) => setEmployee(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Mot de passe</label>
            <div className="input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                className="form-input"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="input-eye"
                title={showPassword ? 'Masquer' : 'Afficher'}
                onClick={() => setShowPassword((v) => !v)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
            <span>{loading ? 'Connexion…' : 'Se connecter'}</span>
            {loading && <span className="spinner" />}
          </button>
        </form>
        <p className="login-footer">
          Seuls les comptes <strong>Admin RH</strong> et <strong>Manager</strong> ont accès à ce panneau.
        </p>
      </div>
    </div>
  );
}
