import { useAuth } from '../context/useAuth';
import type { PageId } from '../types';
import { roleLabel } from '../utils/format';

interface NavItem {
  id: PageId;
  label: string;
  hrOnly?: boolean;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: '📊' },
  { id: 'employees', label: 'Employés', icon: '👥' },
  { id: 'posts', label: 'Publications', icon: '💬' },
  { id: 'schedules', label: 'Plannings', icon: '📅' },
  { id: 'absences', label: 'Imprévus & Absences', icon: '⏱️' },
  { id: 'emergency', label: 'Urgences & SST', icon: '⚠️' },
  { id: 'audit', label: "Journal d'audit", hrOnly: true, icon: '📋' },
];

interface SidebarProps {
  currentPage: PageId;
  open: boolean;
  onNavigate: (page: PageId) => void;
  onClose: () => void;
}

export function Sidebar({ currentPage, open, onNavigate, onClose }: SidebarProps) {
  const { user, isHrAdmin, logout } = useAuth();

  return (
    <>
      <nav className={`sidebar${open ? ' open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <div className="logo-icon small">
              <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
                <rect width="32" height="32" rx="8" fill="url(#lg2)" />
                <path d="M8 10h16M8 16h10M8 22h13" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
                <defs>
                  <linearGradient id="lg2" x1="0" y1="0" x2="32" y2="32">
                    <stop offset="0%" stopColor="#175cd3" />
                    <stop offset="100%" stopColor="#0e9384" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <span className="brand-name">RSE Admin</span>
          </div>
          <button type="button" className="sidebar-close-btn" title="Fermer le menu" onClick={onClose}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="sidebar-user">
          <div className="user-avatar">{user?.employeeNumber?.slice(0, 2).toUpperCase() || '?'}</div>
          <div className="user-info">
            <div className="user-name">{user?.employeeNumber || '—'}</div>
            <div className="user-role">{user ? roleLabel(user.role) : '—'}</div>
          </div>
        </div>

        <ul className="nav-list">
          {NAV_ITEMS.filter((item) => !item.hrOnly || isHrAdmin).map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`nav-item${currentPage === item.id ? ' active' : ''}`}
                onClick={() => {
                  onNavigate(item.id);
                  onClose();
                }}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn-logout"
            onClick={() => {
              if (window.confirm('Voulez-vous vraiment vous déconnecter ?')) logout();
            }}
          >
            Déconnexion
          </button>
        </div>
      </nav>
      {open && <div className="sidebar-overlay" onClick={onClose} />}
    </>
  );
}
