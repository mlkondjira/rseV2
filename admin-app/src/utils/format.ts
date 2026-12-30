import type { PostScope, UserRole, UserStatus } from '../types';

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelative(iso?: string | null): string {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "À l'instant";
  if (diff < 3600) return `Il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `Il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 604800) return `Il y a ${Math.floor(diff / 86400)} j`;
  return formatDate(iso);
}

export function roleLabel(role: UserRole | string): string {
  return ({ hr_admin: 'Admin RH', store_manager: 'Manager', employee: 'Employé' } as Record<string, string>)[role] ?? role;
}

export function statusLabel(status: UserStatus | string): { label: string; className: string } {
  const map: Record<string, { label: string; className: string }> = {
    active: { label: 'Actif', className: 'badge badge-success' },
    suspended: { label: 'Suspendu', className: 'badge badge-warning' },
    offboarded: { label: 'Hors effectifs', className: 'badge badge-danger' },
  };
  return map[status] ?? { label: status, className: 'badge badge-neutral' };
}

export function scopeLabel(scope: PostScope | string): string {
  return ({ company: '🏢 Entreprise', store: '🏬 Magasin', team: '👥 Rayon / Équipe' } as Record<string, string>)[scope] ?? scope;
}

export function csvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function getMondayIso(date = new Date()): string {
  const d = new Date(date);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - (day - 1));
  return d.toISOString().split('T')[0];
}
