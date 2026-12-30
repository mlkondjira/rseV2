import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, ApiOrg, ApiSchedules, ApiShifts, ApiUsers } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/useAuth';
import { useToast } from '../context/ToastContext';
import type { Employee, OrgData, ScheduleDoc, ShiftItem, ShiftSwap } from '../types';
import { formatDate, getMondayIso } from '../utils/format';
import { buildWeeklyMatrixCsv, normalizeShiftCsv } from '../utils/shiftMatrixCsv';

export function SchedulesPage() {
  const { user, isManager, isHrAdmin } = useAuth();
  const canManage = isHrAdmin || isManager;
  const { showToast } = useToast();
  const [tab, setTab] = useState<'shifts' | 'swaps' | 'documents'>('shifts');
  const [org, setOrg] = useState<OrgData>({ stores: [], departments: [] });
  const [users, setUsers] = useState<Employee[]>([]);
  const [storeId, setStoreId] = useState('');
  const [weekStart, setWeekStart] = useState(getMondayIso());
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [docs, setDocs] = useState<ScheduleDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftItem | null>(null);
  const [shiftForm, setShiftForm] = useState({
    userId: '',
    storeId: '',
    date: getMondayIso(),
    startTime: '09:00',
    endTime: '17:00',
    breakMinutes: 30,
    roleLabel: '',
  });

  const [importOpen, setImportOpen] = useState(false);
  const [importWeekDate, setImportWeekDate] = useState(getMondayIso());
  const [importCsv, setImportCsv] = useState('');
  const [importErrors, setImportErrors] = useState<Array<{ line: number; employeeNumber: string; field: string; message: string }>>([]);
  const [importPreview, setImportPreview] = useState<{
    total: number;
    preview: Array<{ line: number; employeeNumber: string; date: string; startTime: string; endTime: string; breakMinutes: number }>;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, usersRes] = await Promise.all([
        ApiOrg.get(),
        canManage ? ApiUsers.list({ limit: 100 }) : Promise.resolve({ items: [] as Employee[] }),
      ]);
      setOrg(orgRes);
      setUsers(usersRes.items ?? []);
      const end = new Date(`${weekStart}T00:00:00`);
      end.setDate(end.getDate() + 6);
      const endDate = end.toISOString().split('T')[0];

      if (tab === 'shifts') {
        const res = await ApiShifts.list({ storeId: storeId || undefined, startDate: weekStart, endDate });
        setShifts(res.items ?? []);
      } else if (tab === 'swaps') {
        const res = await ApiShifts.listSwaps({ scope: 'managed' });
        setSwaps(res.items ?? []);
      } else {
        const res = await ApiSchedules.list({ storeId: storeId || undefined, week: weekStart });
        setDocs(res.items ?? []);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement planning', 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, storeId, weekStart, showToast, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreateShift() {
    setEditingShift(null);
    setShiftForm({
      userId: users[0]?.id ?? '',
      storeId: storeId || user?.storeId || org.stores[0]?.id || '',
      date: weekStart,
      startTime: '09:00',
      endTime: '17:00',
      breakMinutes: 30,
      roleLabel: '',
    });
    setShiftModalOpen(true);
  }

  function openEditShift(s: ShiftItem) {
    setEditingShift(s);
    setShiftForm({
      userId: s.userId,
      storeId: s.storeId,
      date: s.date,
      startTime: s.startTime.slice(0, 5),
      endTime: s.endTime.slice(0, 5),
      breakMinutes: s.breakMinutes,
      roleLabel: s.roleLabel ?? '',
    });
    setShiftModalOpen(true);
  }

  async function handleSaveShift(e: React.FormEvent) {
    e.preventDefault();
    try {
      const basePayload = {
        userId: shiftForm.userId,
        date: shiftForm.date,
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        breakMinutes: Number(shiftForm.breakMinutes) || 0,
        roleLabel: shiftForm.roleLabel.trim() || null,
      };
      if (editingShift) {
        await ApiShifts.update(editingShift.id, basePayload);
      } else {
        await ApiShifts.create({
          ...basePayload,
          storeId: shiftForm.storeId || undefined,
          roleLabel: basePayload.roleLabel ?? undefined,
        });
      }
      showToast(editingShift ? 'Shift mis à jour' : 'Shift créé', 'success');
      setShiftModalOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur enregistrement shift', 'error');
    }
  }

  async function handleDeleteShift(s: ShiftItem) {
    if (!window.confirm(`Supprimer le shift du ${formatDate(s.date)} ?`)) return;
    try {
      await ApiShifts.delete(s.id);
      showToast('Shift supprimé', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur suppression shift', 'error');
    }
  }

  function downloadWeeklyMatrixTemplate() {
    const { csv, mondayIso } = buildWeeklyMatrixCsv(importWeekDate, users, org.departments);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `planning-semaine-${mondayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleShiftCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportCsv(String(reader.result ?? ''));
      setImportPreview(null);
      setImportErrors([]);
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleDryRunImport() {
    setImportErrors([]);
    const normalized = normalizeShiftCsv(importCsv);
    if (normalized.warnings.length > 0) {
      setImportPreview(null);
      setImportErrors(normalized.warnings.map((message, idx) => ({ line: idx + 1, employeeNumber: '—', field: 'grille', message })));
      showToast('Certaines cellules de la grille semaine sont invalides.', 'error');
      return;
    }
    try {
      const res = await ApiShifts.importCsv(normalized.csv, true);
      setImportPreview({ total: res.total ?? 0, preview: res.preview ?? [] });
    } catch (err) {
      setImportPreview(null);
      if (err instanceof ApiError && Array.isArray((err.details as { errors?: unknown })?.errors)) {
        setImportErrors((err.details as { errors: Array<{ line: number; employeeNumber: string; field: string; message: string }> }).errors);
      }
      showToast(err instanceof Error ? err.message : 'CSV shifts invalide', 'error');
    }
  }

  async function handleImportShifts() {
    const normalized = normalizeShiftCsv(importCsv);
    if (normalized.warnings.length > 0) {
      setImportErrors(normalized.warnings.map((message, idx) => ({ line: idx + 1, employeeNumber: '—', field: 'grille', message })));
      showToast('Corrigez les cellules invalides avant d’importer.', 'error');
      return;
    }
    if (!window.confirm('Importer tous les shifts valides de ce CSV ?')) return;
    setImportErrors([]);
    try {
      const res = await ApiShifts.importCsv(normalized.csv, false);
      showToast(`${res.created ?? 0} shifts importés`, 'success');
      setImportOpen(false);
      setImportCsv('');
      setImportPreview(null);
      await load();
    } catch (err) {
      if (err instanceof ApiError && Array.isArray((err.details as { errors?: unknown })?.errors)) {
        setImportErrors((err.details as { errors: Array<{ line: number; employeeNumber: string; field: string; message: string }> }).errors);
      }
      showToast(err instanceof Error ? err.message : 'Échec import shifts', 'error');
    }
  }

  async function handlePublishDoc(doc: ScheduleDoc) {
    try {
      await ApiSchedules.update(doc.id, { status: 'published' });
      showToast('Planning publié', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur publication', 'error');
    }
  }

  async function handleDeleteDoc(doc: ScheduleDoc) {
    if (!window.confirm(`Supprimer le document "${doc.title || 'Planning'}" ?`)) return;
    try {
      await ApiSchedules.delete(doc.id);
      showToast('Document supprimé', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur suppression', 'error');
    }
  }

  async function decideSwap(id: string, status: 'approved' | 'rejected') {
    try {
      await ApiShifts.decideSwap(id, status);
      showToast(status === 'approved' ? 'Échange approuvé' : 'Échange refusé', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur décision', 'error');
    }
  }

  return (
    <div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className={`btn btn-sm ${tab === 'shifts' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('shifts')}>Shifts</button>
          <button type="button" className={`btn btn-sm ${tab === 'swaps' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('swaps')}>Échanges</button>
          <button type="button" className={`btn btn-sm ${tab === 'documents' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('documents')}>Documents</button>
        </div>
        <select className="filter-select" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          <option value="">Tous les magasins</option>
          {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {tab !== 'swaps' && (
          <input
            type="date"
            className="filter-select"
            value={weekStart}
            onChange={(e) => {
              if (e.target.value) setWeekStart(getMondayIso(new Date(`${e.target.value}T00:00:00`)));
            }}
          />
        )}
        {tab === 'shifts' && canManage && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setImportOpen(true)}>Import CSV</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateShift}>+ Ajouter shift</button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="loading-state"><div className="spinner spinner-dark" /> Chargement…</div>
      ) : tab === 'shifts' ? (
        <div className="card">
          <table className="table">
            <thead>
              <tr><th>Collaborateur</th><th>Date</th><th>Horaire</th><th>Pause</th><th>Poste / Rayon</th>{canManage && <th style={{ textAlign: 'right' }}>Actions</th>}</tr>
            </thead>
            <tbody>
              {shifts.length === 0 ? (
                <tr><td colSpan={canManage ? 6 : 5} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Aucun shift sur cette semaine</td></tr>
              ) : (
                shifts.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600 }}>{s.user?.name || 'Salarié'}</td>
                    <td>{formatDate(s.date)}</td>
                    <td style={{ color: 'var(--primary)', fontWeight: 600 }}>{s.startTime.slice(0, 5)} – {s.endTime.slice(0, 5)}</td>
                    <td className="td-muted">{s.breakMinutes} min</td>
                    <td className="td-muted">{s.roleLabel || s.deptName || '—'}</td>
                    {canManage && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditShift(s)}>Modifier</button>
                        <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => handleDeleteShift(s)}>✕</button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'swaps' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {swaps.length === 0 ? (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>Aucun échange</div>
          ) : (
            swaps.map((sw) => (
              <div key={sw.id} className="card" style={{ padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{sw.requester?.name || 'Salarié'} ↔ {sw.target?.name || 'Offre ouverte'}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    Statut : <strong>{sw.status}</strong> · Demandé le {formatDate(sw.createdAt)}
                  </div>
                </div>
                {isManager && sw.status === 'pending_manager' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => decideSwap(sw.id, 'rejected')}>Refuser</button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => decideSwap(sw.id, 'approved')}>Approuver</button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="card">
          <table className="table">
            <thead>
              <tr><th>Titre</th><th>Semaine</th><th>Statut</th>{canManage && <th style={{ textAlign: 'right' }}>Actions</th>}</tr>
            </thead>
            <tbody>
              {docs.length === 0 ? (
                <tr><td colSpan={canManage ? 4 : 3} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Aucun document planning</td></tr>
              ) : (
                docs.map((d) => (
                  <tr key={d.id}>
                    <td style={{ fontWeight: 600 }}>{d.title || 'Planning'}</td>
                    <td>{formatDate(d.weekStart)}</td>
                    <td><span className="badge badge-neutral">{d.status}</span></td>
                    {canManage && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {d.status !== 'published' && (
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => handlePublishDoc(d)}>Publier</button>
                        )}
                        <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => handleDeleteDoc(d)}>Supprimer</button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={shiftModalOpen} title={editingShift ? 'Modifier le shift' : 'Nouveau shift'} onClose={() => setShiftModalOpen(false)}>
        <form onSubmit={handleSaveShift} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Collaborateur *</label>
            <select className="form-input" required value={shiftForm.userId} onChange={(e) => setShiftForm((f) => ({ ...f, userId: e.target.value }))}>
              <option value="">— Sélectionner —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.firstName} {u.lastName} ({u.employeeNumber})</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Date *</label>
            <input type="date" className="form-input" required value={shiftForm.date} onChange={(e) => setShiftForm((f) => ({ ...f, date: e.target.value }))} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div className="form-group">
              <label className="form-label">Début</label>
              <input type="time" className="form-input" required value={shiftForm.startTime} onChange={(e) => setShiftForm((f) => ({ ...f, startTime: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Fin</label>
              <input type="time" className="form-input" required value={shiftForm.endTime} onChange={(e) => setShiftForm((f) => ({ ...f, endTime: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Pause (min)</label>
              <input type="number" min={0} className="form-input" value={shiftForm.breakMinutes} onChange={(e) => setShiftForm((f) => ({ ...f, breakMinutes: Number(e.target.value) }))} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Poste / Libellé</label>
            <input className="form-input" value={shiftForm.roleLabel} onChange={(e) => setShiftForm((f) => ({ ...f, roleLabel: e.target.value }))} placeholder="ex : Caisse, Ouverture" />
          </div>
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShiftModalOpen(false)}>Annuler</button>
            <button type="submit" className="btn btn-primary">{editingShift ? 'Enregistrer' : 'Créer'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={importOpen} title="Import CSV de shifts (Grille semaine)" large onClose={() => setImportOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ padding: 12, background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                Semaine du :
                <input
                  type="date"
                  className="filter-select"
                  value={importWeekDate}
                  onChange={(e) => setImportWeekDate(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={downloadWeeklyMatrixTemplate}>
                  ⬇ Générer grille semaine (.csv)
                </button>
                <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                  📂 Charger un fichier .csv
                  <input type="file" accept=".csv,text/csv" hidden onChange={handleShiftCsvFile} />
                </label>
              </div>
            </div>
            <div style={{ color: 'var(--text-muted)', lineHeight: 1.5 }}>
              1. Choisissez une date et téléchargez la <strong>grille semaine</strong> (1 ligne par collaborateur, colonnes Lundi → Dimanche).<br />
              2. Modifiez les créneaux dans Excel (<code>08H-16H</code>, <code>06H30-13H</code>, <code>17H-00H</code>, <code>REPOS</code> ou <code>CONGE</code>), puis réimportez le fichier ici.
            </div>
          </div>

          <textarea
            className="form-input"
            rows={6}
            value={importCsv}
            onChange={(e) => {
              setImportCsv(e.target.value);
              setImportPreview(null);
              setImportErrors([]);
            }}
            placeholder={'matricule;date;debut;fin;pause_minutes;poste;notes\nE001;2026-12-30;08:00;16:00;30;Caisse;Ouverture'}
          />

          {importErrors.length > 0 && (
            <div className="alert alert-error" style={{ maxHeight: 180, overflowY: 'auto' }}>
              <strong>Erreurs détectées ({importErrors.length}) :</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {importErrors.slice(0, 15).map((er, idx) => (
                  <li key={idx}>
                    Ligne {er.line} ({er.employeeNumber || '—'}) — <strong>{er.field}</strong> : {er.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {importPreview && (
            <div>
              <div className="alert alert-success">✓ {importPreview.total} shifts valides prêts à être importés.</div>
              <table className="table">
                <thead><tr><th>Ligne</th><th>Matricule</th><th>Date</th><th>Début</th><th>Fin</th><th>Pause</th></tr></thead>
                <tbody>
                  {importPreview.preview.map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td><td>{r.employeeNumber}</td><td>{r.date}</td><td>{r.startTime}</td><td>{r.endTime}</td><td>{r.breakMinutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" disabled={!importCsv.trim()} onClick={handleDryRunImport}>Vérifier</button>
            <button type="button" className="btn btn-primary" disabled={!importCsv.trim()} onClick={handleImportShifts}>Importer</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
