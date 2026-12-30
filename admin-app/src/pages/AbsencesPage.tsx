import { useCallback, useEffect, useState } from 'react';
import { ApiAbsences } from '../api/client';
import { Modal } from '../components/Modal';
import { useToast } from '../context/ToastContext';
import type { AbsenceItem } from '../types';
import { formatDateTime } from '../utils/format';

export function AbsencesPage() {
  const { showToast } = useToast();
  const [items, setItems] = useState<AbsenceItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AbsenceItem | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ApiAbsences.list({ status: statusFilter || undefined, limit: 100 });
      setItems(res.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateStatus(id: string, status: string, managerNote?: string) {
    try {
      await ApiAbsences.updateStatus(id, status, managerNote);
      showToast('Statut mis à jour', 'success');
      setSelected(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur mise à jour', 'error');
    }
  }

  return (
    <div>
      <div className="toolbar">
        <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Tous les statuts</option>
          <option value="pending">En attente</option>
          <option value="acknowledged">Pris en compte</option>
          <option value="justified">Justifié</option>
          <option value="rejected">Refusé</option>
        </select>
        <button type="button" className="btn btn-outline btn-sm" style={{ marginLeft: 'auto' }} onClick={load}>Actualiser</button>
      </div>

      <div className="card">
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Collaborateur</th>
                <th>Type</th>
                <th>Magasin / Rayon</th>
                <th>Date</th>
                <th>Retard</th>
                <th>Statut</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32 }}>Chargement…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Aucun signalement</td></tr>
              ) : (
                items.map((item) => {
                  const fullName = `${item.user?.first_name ?? ''} ${item.user?.last_name ?? ''}`.trim() || item.user?.employee_number || '—';
                  return (
                    <tr key={item.id} style={item.status === 'pending' ? { background: 'var(--danger-bg)' } : undefined}>
                      <td style={{ fontWeight: 600 }}>{fullName}</td>
                      <td><span className="badge badge-neutral">{item.type}</span></td>
                      <td className="td-muted">{item.store?.name ?? '—'}{item.department?.name ? ` · ${item.department.name}` : ''}</td>
                      <td className="td-muted">{formatDateTime(item.created_at)}</td>
                      <td className="td-muted">{item.estimated_delay_minutes ? `${item.estimated_delay_minutes} min` : 'Journée'}</td>
                      <td><span className="badge badge-info">{item.status}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setSelected(item); setNote(item.manager_note ?? ''); }}>
                          Traiter
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(selected)} title="Traiter le signalement" onClose={() => setSelected(null)}>
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 14 }}>
              <strong>Motif :</strong> {selected.reason || 'Aucun motif écrit.'}
            </div>
            <div className="form-group">
              <label className="form-label">Note interne (Manager / RH)</label>
              <textarea className="form-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline" onClick={() => updateStatus(selected.id, 'rejected', note)}>Rejeter</button>
              <button type="button" className="btn btn-outline" onClick={() => updateStatus(selected.id, 'justified', note)}>Justifié</button>
              <button type="button" className="btn btn-primary" onClick={() => updateStatus(selected.id, 'acknowledged', note)}>Pris en compte</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
