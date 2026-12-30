import React, { useCallback, useEffect, useState } from 'react';
import { ApiOrg, ApiUsers } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/useAuth';
import { useToast } from '../context/ToastContext';
import type { Employee, OrgData, UserRole, UserStatus } from '../types';
import { csvCell, roleLabel, statusLabel } from '../utils/format';

export function EmployeesPage() {
  const { isHrAdmin } = useAuth();
  const { showToast } = useToast();
  const [org, setOrg] = useState<OrgData>({ stores: [], departments: [] });
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<Employee | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formState, setFormState] = useState({
    employeeNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    role: 'employee' as UserRole,
    storeId: '',
    departmentId: '',
  });
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState('');
  const [importCountry, setImportCountry] = useState('FR');
  const [importPreview, setImportPreview] = useState<{ total: number; rows: Array<{ employeeNumber: string; firstName: string; lastName: string; role: string }> } | null>(null);
  const [tempPasswordModal, setTempPasswordModal] = useState<{ name: string; password: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orgRes, usersRes] = await Promise.all([
        ApiOrg.get(),
        ApiUsers.list({
          page,
          limit: 20,
          q: search || undefined,
          role: roleFilter || undefined,
          status: statusFilter || undefined,
          storeId: storeFilter || undefined,
        }),
      ]);
      setOrg(orgRes);
      setEmployees(usersRes.items ?? []);
      setTotal(usersRes.total ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, [page, search, roleFilter, statusFilter, storeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setFormState({ employeeNumber: '', firstName: '', lastName: '', phone: '', role: 'employee', storeId: '', departmentId: '' });
    setFormOpen(true);
  }

  function openEdit(emp: Employee) {
    setEditing(emp);
    setFormState({
      employeeNumber: emp.employeeNumber,
      firstName: emp.firstName,
      lastName: emp.lastName,
      phone: emp.phone ?? '',
      role: emp.role,
      storeId: emp.storeId ?? '',
      departmentId: emp.departmentId ?? '',
    });
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editing) {
        await ApiUsers.update(editing.id, {
          firstName: formState.firstName,
          lastName: formState.lastName,
          phone: formState.phone || null,
          role: formState.role,
          storeId: formState.storeId || null,
          departmentId: formState.departmentId || null,
        });
        showToast('Employé mis à jour', 'success');
      } else {
        const res = await ApiUsers.create({
          employeeNumber: formState.employeeNumber,
          firstName: formState.firstName,
          lastName: formState.lastName,
          phone: formState.phone || undefined,
          role: formState.role,
          storeId: formState.storeId || undefined,
          departmentId: formState.departmentId || undefined,
        });
        showToast(
          res.temporaryPassword ? `Employé créé. Mot de passe temporaire : ${res.temporaryPassword}` : 'Employé créé',
          'success',
          8000,
        );
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  }

  async function handleStatusChange(emp: Employee, status: UserStatus) {
    if (!window.confirm(`Changer le statut de ${emp.firstName} ${emp.lastName} vers "${status}" ?`)) return;
    try {
      await ApiUsers.setStatus(emp.id, status);
      showToast('Statut mis à jour', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  }

  async function handleResetPassword(emp: Employee) {
    if (!window.confirm(`Réinitialiser le mot de passe de ${emp.firstName} ${emp.lastName} ?`)) return;
    try {
      const res = await ApiUsers.resetPassword(emp.id);
      setTempPasswordModal({ name: `${emp.firstName} ${emp.lastName}`, password: res.temporaryPassword });
      showToast('Mot de passe réinitialisé', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur réinitialisation', 'error');
    }
  }

  async function handleUnlock(emp: Employee) {
    try {
      await ApiUsers.unlock(emp.id);
      showToast(`Compte de ${emp.firstName} ${emp.lastName} déverrouillé`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur déverrouillage', 'error');
    }
  }

  async function handleCreateDepartment() {
    if (!formState.storeId) {
      showToast('Sélectionnez d’abord un magasin.', 'warning');
      return;
    }
    const name = window.prompt('Nom du nouveau rayon / équipe :')?.trim();
    if (!name) return;
    try {
      const created = await ApiOrg.createDepartment(formState.storeId, name);
      setOrg((prev) => ({ ...prev, departments: [...prev.departments, created] }));
      setFormState((s) => ({ ...s, departmentId: created.id }));
      showToast(`Rayon "${created.name}" créé`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur création rayon', 'error');
    }
  }

  async function handleDryRun() {
    try {
      const res = await ApiUsers.importCsv(importCsv, importCountry, true);
      setImportPreview({ total: res.total ?? 0, rows: res.preview ?? [] });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CSV invalide', 'error');
    }
  }

  async function handleImport() {
    if (!window.confirm('Créer les employés du fichier CSV ?')) return;
    try {
      const res = await ApiUsers.importCsv(importCsv, importCountry, false);
      showToast(`${res.created ?? 0} employés importés`, 'success');
      if (res.credentials?.length) {
        const csv =
          'Matricule,Prénom,Nom,Mot de passe temporaire\n' +
          res.credentials.map((c) => [c.employeeNumber, c.firstName, c.lastName, c.temporaryPassword].map(csvCell).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'identifiants-temporaires.csv';
        a.click();
        URL.revokeObjectURL(url);
      }
      setImportOpen(false);
      setImportCsv('');
      setImportPreview(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Échec de l'import", 'error');
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const filteredDepts = org.departments.filter((d) => !formState.storeId || d.storeId === formState.storeId);

  return (
    <div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="search-box">
          <input
            type="text"
            placeholder="Nom, matricule…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select className="filter-select" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
          <option value="">Tous les rôles</option>
          <option value="hr_admin">Admin RH</option>
          <option value="store_manager">Manager</option>
          <option value="employee">Employé</option>
        </select>
        <select className="filter-select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">Tous les statuts</option>
          <option value="active">Actif</option>
          <option value="suspended">Suspendu</option>
          <option value="offboarded">Hors effectifs</option>
        </select>
        {isHrAdmin && (
          <select className="filter-select" value={storeFilter} onChange={(e) => { setStoreFilter(e.target.value); setPage(1); }}>
            <option value="">Tous les magasins</option>
            {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {isHrAdmin && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setImportOpen(true)}>Import CSV</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>+ Ajouter</button>
          </div>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Collaborateur</th>
                <th>Matricule</th>
                <th>Rôle</th>
                <th>Magasin / Rayon</th>
                {isHrAdmin && <th>Téléphone</th>}
                <th>Statut</th>
                {isHrAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={isHrAdmin ? 7 : 5} style={{ textAlign: 'center', padding: 32 }}>Chargement…</td></tr>
              ) : employees.length === 0 ? (
                <tr><td colSpan={isHrAdmin ? 7 : 5} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>Aucun employé trouvé</td></tr>
              ) : (
                employees.map((u) => {
                  const store = org.stores.find((s) => s.id === u.storeId);
                  const dept = org.departments.find((d) => d.id === u.departmentId);
                  const st = statusLabel(u.status);
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{u.firstName} {u.lastName}</td>
                      <td className="td-muted">{u.employeeNumber}</td>
                      <td><span className="badge badge-neutral">{roleLabel(u.role)}</span></td>
                      <td className="td-muted">{store?.name ?? '—'}{dept ? ` · ${dept.name}` : ''}</td>
                      {isHrAdmin && <td className="td-muted">{u.phone || '—'}</td>}
                      <td><span className={st.className}>{st.label}</span></td>
                      {isHrAdmin && (
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(u)}>Modifier</button>
                          <button type="button" className="btn btn-ghost btn-sm" title="Réinitialiser le mot de passe" onClick={() => handleResetPassword(u)}>MDP</button>
                          {u.lockedUntil && new Date(u.lockedUntil) > new Date() && (
                            <button type="button" className="btn btn-ghost btn-sm" title="Déverrouiller le compte" onClick={() => handleUnlock(u)}>Débloquer</button>
                          )}
                          {u.status === 'active' ? (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => handleStatusChange(u, 'offboarded')}>Désactiver</button>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleStatusChange(u, 'active')}>Réactiver</button>
                          )}
                        </td>
                      )}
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

      <Modal open={formOpen} title={editing ? "Modifier l'employé" : 'Ajouter un employé'} onClose={() => setFormOpen(false)}>
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Matricule *</label>
            <input className="form-input" required readOnly={Boolean(editing)} value={formState.employeeNumber} onChange={(e) => setFormState((s) => ({ ...s, employeeNumber: e.target.value }))} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="form-group">
              <label className="form-label">Prénom *</label>
              <input className="form-input" required value={formState.firstName} onChange={(e) => setFormState((s) => ({ ...s, firstName: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Nom *</label>
              <input className="form-input" required value={formState.lastName} onChange={(e) => setFormState((s) => ({ ...s, lastName: e.target.value }))} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Téléphone</label>
            <input className="form-input" value={formState.phone} onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Rôle</label>
            <select className="form-input" value={formState.role} onChange={(e) => setFormState((s) => ({ ...s, role: e.target.value as UserRole }))}>
              <option value="employee">Employé</option>
              <option value="store_manager">Manager</option>
              {isHrAdmin && <option value="hr_admin">Admin RH</option>}
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="form-group">
              <label className="form-label">Magasin</label>
              <select className="form-input" value={formState.storeId} onChange={(e) => setFormState((s) => ({ ...s, storeId: e.target.value, departmentId: '' }))}>
                <option value="">— Aucun —</option>
                {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Rayon</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select className="form-input" value={formState.departmentId} onChange={(e) => setFormState((s) => ({ ...s, departmentId: e.target.value }))}>
                  <option value="">— Aucun —</option>
                  {filteredDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                {isHrAdmin && (
                  <button type="button" className="btn btn-outline btn-sm" title="Créer un nouveau rayon" onClick={handleCreateDepartment}>+</button>
                )}
              </div>
            </div>
          </div>
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" onClick={() => setFormOpen(false)}>Annuler</button>
            <button type="submit" className="btn btn-primary">{editing ? 'Enregistrer' : 'Créer'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={importOpen} title="Import CSV d'employés" large onClose={() => setImportOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Indicatif pays (défaut FR)</label>
            <input className="form-input" value={importCountry} onChange={(e) => setImportCountry(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Contenu CSV</label>
            <textarea className="form-input" rows={6} value={importCsv} onChange={(e) => setImportCsv(e.target.value)} placeholder="matricule,prenom,nom,telephone,role,..." />
          </div>
          {importPreview && (
            <div>
              <div className="alert alert-success">✓ Fichier valide : <strong>{importPreview.total}</strong> employés prêts.</div>
              <table className="table">
                <thead><tr><th>Matricule</th><th>Prénom</th><th>Nom</th><th>Rôle</th></tr></thead>
                <tbody>
                  {importPreview.rows.map((r, i) => (
                    <tr key={`${r.employeeNumber}-${i}`}>
                      <td>{r.employeeNumber}</td><td>{r.firstName}</td><td>{r.lastName}</td><td>{roleLabel(r.role)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" disabled={!importCsv.trim()} onClick={handleDryRun}>Tester (dry run)</button>
            <button type="button" className="btn btn-primary" disabled={!importCsv.trim()} onClick={handleImport}>Importer</button>
          </div>
        </div>
      </Modal>
      <Modal open={Boolean(tempPasswordModal)} title="Mot de passe temporaire" onClose={() => setTempPasswordModal(null)}>
        {tempPasswordModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 14 }}>
              Nouveau mot de passe temporaire pour <strong>{tempPasswordModal.name}</strong> (à communiquer une seule fois) :
            </p>
            <div style={{ padding: 14, background: 'var(--bg)', borderRadius: 8, fontFamily: 'monospace', fontSize: 18, fontWeight: 700, textAlign: 'center', letterSpacing: 1 }}>
              {tempPasswordModal.password}
            </div>
            <div className="modal-footer" style={{ padding: 0 }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  navigator.clipboard?.writeText(tempPasswordModal.password);
                  showToast('Mot de passe copié', 'success');
                }}
              >
                Copier
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setTempPasswordModal(null)}>Fermer</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
