import { useCallback, useEffect, useState } from 'react';
import { ApiAbsences, ApiOrg } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/useAuth';
import { useToast } from '../context/ToastContext';
import type { AbsenceItem, OrgData } from '../types';
import { formatDateTime } from '../utils/format';

const TYPE_LABELS: Record<string, string> = {
  late: 'Retard',
  illness: 'Maladie',
  family_emergency: 'Urgence familiale',
  transport: 'Transport',
  other: 'Autre',
};

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  pending: { label: 'En attente', className: 'badge badge-warning' },
  acknowledged: { label: 'Pris en compte', className: 'badge badge-info' },
  justified: { label: 'Justifié', className: 'badge badge-success' },
  rejected: { label: 'Refusé', className: 'badge badge-danger' },
};

const PAGE_SIZE = 30;

export function AbsencesPage() {
  const { isHrAdmin } = useAuth();
  const { showToast } = useToast();
  const [org, setOrg] = useState<OrgData>({ stores: [], departments: [] });
  const [items, setItems] = useState<AbsenceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AbsenceItem | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, absRes] = await Promise.all([
        ApiOrg.get(),
        ApiAbsences.list({
          status: statusFilter || undefined,
          type: typeFilter || undefined,
          storeId: storeFilter || undefined,
          page,
          limit: PAGE_SIZE,
        }),
      ]);
      setOrg(orgRes);
      setItems(absRes.items ?? []);
      setTotal(absRes.total ?? absRes.items?.length ?? 0);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, storeFilter, page, showToast]);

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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <select className="filter-select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">Tous les statuts</option>
          <option value="pending">En attente</option>
          <option value="acknowledged">Pris en compte</option>
          <option value="justified">Justifié</option>
          <option value="rejected">Refusé</option>
        </select>
        <select className="filter-select" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
          <option value="">Tous les motifs</option>
          {Object.entries(TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
        {isHrAdmin && (
          <select className="filter-select" value={storeFilter} onChange={(e) => { setStoreFilter(e.target.value); setPage(1); }}>
            <option value="">Tous les magasins</option>
            {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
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
                  const st = STATUS_LABELS[item.status] ?? { label: item.status, className: 'badge badge-neutral' };
                  return (
                    <tr key={item.id} style={item.status === 'pending' ? { background: 'var(--danger-bg)' } : undefined}>
                      <td style={{ fontWeight: 600 }}>{fullName}</td>
                      <td><span className="badge badge-neutral">{TYPE_LABELS[item.type] ?? item.type}</span></td>
                      <td className="td-muted">{item.store?.name ?? '—'}{item.department?.name ? ` · ${item.department.name}` : ''}</td>
                      <td className="td-muted">{formatDateTime(item.created_at)}</td>
                      <td className="td-muted">{item.estimated_delay_minutes ? `${item.estimated_delay_minutes} min` : 'Journée'}</td>
                      <td><span className={st.className}>{st.label}</span></td>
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
        {totalPages > 1 && (
          <div className="pagination" style={{ padding: 12 }}>
            <span className="pagination-info">Page {page} / {totalPages} ({total})</span>
            <div className="pagination-btns">
              <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Précédent</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Suivant</button>
            </div>
          </div>
        )}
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
