import { useCallback, useEffect, useState } from 'react';
import { ApiAudit } from '../api/client';
import { useToast } from '../context/ToastContext';
import type { AuditLog } from '../types';
import { csvCell, formatDateTime } from '../utils/format';

export function AuditPage() {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ApiAudit.list({ limit: 50, action: actionFilter || undefined });
      setLogs(res.items ?? []);
      setNextCursor(res.nextCursor ?? null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement audit', 'error');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await ApiAudit.list({ limit: 50, action: actionFilter || undefined, cursor: nextCursor });
      setLogs((prev) => [...prev, ...(res.items ?? [])]);
      setNextCursor(res.nextCursor ?? null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement audit', 'error');
    } finally {
      setLoadingMore(false);
    }
  }

  function exportCsv() {
    const header = 'Date,Action,Acteur,Cible,Métadonnées\n';
    const body = logs
      .map((l) => [
        l.createdAt || l.created_at || '',
        l.action,
        l.actor?.employeeNumber || '',
        l.targetId || '',
        l.metadata ? JSON.stringify(l.metadata) : '',
      ].map(csvCell).join(','))
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div className="toolbar">
        <select className="filter-select" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
          <option value="">Toutes les actions</option>
          <option value="auth.">Authentification</option>
          <option value="user.">Utilisateurs</option>
          <option value="post.">Publications</option>
          <option value="absence.">Absences</option>
          <option value="shift.">Shifts</option>
          <option value="emergency.">Urgences</option>
        </select>
        <button type="button" className="btn btn-outline btn-sm" style={{ marginLeft: 'auto' }} onClick={exportCsv}>
          Exporter CSV
        </button>
      </div>

      <div className="card">
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Date</th><th>Action</th><th>Acteur</th><th>Cible</th><th>Détails</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 32 }}>Chargement…</td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Aucun événement</td></tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(log.createdAt || log.created_at)}</td>
                    <td><span className="badge badge-neutral">{log.action}</span></td>
                    <td className="td-muted">{log.actor?.employeeNumber || '—'}</td>
                    <td className="td-muted">{log.targetId || '—'}</td>
                    <td className="td-muted" style={{ fontSize: 12, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {log.metadata ? Object.entries(log.metadata).slice(0, 3).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && nextCursor && (
          <div style={{ textAlign: 'center', padding: 12 }}>
            <button type="button" className="btn btn-outline btn-sm" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Chargement…' : 'Charger plus'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
