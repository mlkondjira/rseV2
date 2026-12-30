import { useEffect, useState } from 'react';
import { ApiAbsences, ApiPosts, ApiSchedules, ApiShifts, ApiUsers } from '../api/client';
import { useAuth } from '../context/useAuth';
import type { PageId } from '../types';
import { getMondayIso } from '../utils/format';

interface DashboardProps {
  onNavigate: (page: PageId) => void;
}

export function DashboardPage({ onNavigate }: DashboardProps) {
  const { user, isHrAdmin } = useAuth();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalPosts: 0,
    activeSchedules: 0,
    pendingAbsences: 0,
    weekShifts: 0,
    pendingSwaps: 0,
  });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const monday = getMondayIso();
      const sunday = new Date(`${monday}T00:00:00`);
      sunday.setDate(sunday.getDate() + 6);
      const endDate = sunday.toISOString().split('T')[0];

      const [usersRes, postsRes, schedsRes, absRes, shiftsRes, swapsRes] = await Promise.allSettled([
        isHrAdmin ? ApiUsers.list({ limit: 1 }) : Promise.resolve({ total: 0, items: [], page: 1, limit: 1 }),
        ApiPosts.feed({ limit: 50 }),
        ApiSchedules.list({ week: monday }),
        ApiAbsences.list({ status: 'pending', limit: 100 }),
        ApiShifts.list({ startDate: monday, endDate }),
        ApiShifts.listSwaps({ status: 'pending_manager', scope: 'managed' }),
      ]);

      if (!active) return;
      setStats({
        totalUsers: usersRes.status === 'fulfilled' ? usersRes.value.total ?? 0 : 0,
        totalPosts: postsRes.status === 'fulfilled' ? postsRes.value.items?.length ?? 0 : 0,
        activeSchedules: schedsRes.status === 'fulfilled' ? schedsRes.value.items?.length ?? 0 : 0,
        pendingAbsences: absRes.status === 'fulfilled' ? absRes.value.items?.length ?? 0 : 0,
        weekShifts: shiftsRes.status === 'fulfilled' ? shiftsRes.value.items?.length ?? 0 : 0,
        pendingSwaps: swapsRes.status === 'fulfilled' ? swapsRes.value.items?.length ?? 0 : 0,
      });
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [isHrAdmin]);

  const dateLabel = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card" style={{ padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>
            Bonjour {user?.firstName || user?.employeeNumber || '👋'}
          </h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13, textTransform: 'capitalize' }}>{dateLabel}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('posts')}>
            Nouvelle publication
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate('schedules')}>
            Voir les plannings
          </button>
        </div>
      </div>

      {loading ? (
        <div className="loading-state"><div className="spinner spinner-dark" /> Chargement des indicateurs…</div>
      ) : (
        <div className="stats-grid">
          {isHrAdmin && (
            <button type="button" className="stat-card" style={{ textAlign: 'left', border: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => onNavigate('employees')}>
              <div className="stat-value">{stats.totalUsers}</div>
              <div className="stat-label">Collaborateurs</div>
            </button>
          )}
          <button type="button" className="stat-card" style={{ textAlign: 'left', border: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => onNavigate('posts')}>
            <div className="stat-value">{stats.totalPosts}</div>
            <div className="stat-label">Publications récentes</div>
          </button>
          <button type="button" className="stat-card" style={{ textAlign: 'left', border: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => onNavigate('schedules')}>
            <div className="stat-value">{stats.weekShifts}</div>
            <div className="stat-label">Shifts cette semaine ({stats.activeSchedules} doc.)</div>
          </button>
          <button type="button" className="stat-card" style={{ textAlign: 'left', border: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => onNavigate('absences')}>
            <div className="stat-value" style={stats.pendingAbsences > 0 ? { color: '#ef4444' } : undefined}>{stats.pendingAbsences}</div>
            <div className="stat-label">{stats.pendingAbsences > 0 ? 'Imprévus à traiter' : 'Aucun imprévu en attente'}</div>
          </button>
          <button type="button" className="stat-card" style={{ textAlign: 'left', border: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => onNavigate('schedules')}>
            <div className="stat-value" style={stats.pendingSwaps > 0 ? { color: '#f59e0b' } : undefined}>{stats.pendingSwaps}</div>
            <div className="stat-label">{stats.pendingSwaps > 0 ? 'Échanges à valider' : 'Aucun échange en attente'}</div>
          </button>
        </div>
      )}
    </div>
  );
}
