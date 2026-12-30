import React, { useCallback, useEffect, useState } from 'react';
import { ApiEmergency, ApiOrg } from '../api/client';
import { Modal } from '../components/Modal';
import { useToast } from '../context/ToastContext';
import type { EmergencyContact, OrgData } from '../types';

const CATEGORIES: Record<string, { label: string; icon: string; color: string; bg: string }> = {
  sst: { label: 'SST', icon: '⛑️', color: '#b91c1c', bg: '#fee2e2' },
  security: { label: 'Sécurité', icon: '🛡️', color: '#1d4ed8', bg: '#dbeafe' },
  management: { label: 'Direction', icon: '🏢', color: '#6d28d9', bg: '#ede9fe' },
  medical: { label: 'Médical', icon: '🏥', color: '#047857', bg: '#d1fae5' },
  maintenance: { label: 'Maintenance', icon: '🔧', color: '#b45309', bg: '#fef3c7' },
};

export function EmergencyPage() {
  const { showToast } = useToast();
  const [org, setOrg] = useState<OrgData>({ stores: [], departments: [] });
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [storeFilter, setStoreFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmergencyContact | null>(null);
  const [form, setForm] = useState({ title: '', category: 'sst', contactName: '', phone: '', storeId: '', notes: '', isDuty: false });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, listRes] = await Promise.all([
        ApiOrg.get(),
        ApiEmergency.list({ storeId: storeFilter || undefined }),
      ]);
      setOrg(orgRes);
      setContacts(listRes.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement', 'error');
    } finally {
      setLoading(false);
    }
  }, [storeFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm({ title: '', category: 'sst', contactName: '', phone: '', storeId: '', notes: '', isDuty: false });
    setFormOpen(true);
  }

  function openEdit(c: EmergencyContact) {
    setEditing(c);
    setForm({
      title: c.title,
      category: c.category,
      contactName: c.contactName ?? '',
      phone: c.phone,
      storeId: c.storeId ?? '',
      notes: c.notes ?? '',
      isDuty: Boolean(c.isDuty),
    });
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        title: form.title,
        category: form.category,
        contactName: form.contactName || undefined,
        phone: form.phone,
        storeId: form.storeId || null,
        notes: form.notes || undefined,
        isDuty: form.isDuty,
      };
      if (editing) await ApiEmergency.update(editing.id, payload);
      else await ApiEmergency.create(payload);
      showToast(editing ? 'Contact mis à jour' : 'Contact créé', 'success');
      setFormOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur enregistrement', 'error');
    }
  }

  async function handleDelete(c: EmergencyContact) {
    if (!window.confirm(`Supprimer le contact "${c.title}" ?`)) return;
    try {
      await ApiEmergency.delete(c.id);
      showToast('Contact supprimé', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur suppression', 'error');
    }
  }

  return (
    <div>
      <div className="toolbar">
        <select className="filter-select" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
          <option value="">Tous les magasins</option>
          {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={openCreate}>+ Nouveau contact</button>
      </div>

      {loading ? (
        <div className="loading-state"><div className="spinner spinner-dark" /> Chargement…</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          {contacts.length === 0 ? (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)', gridColumn: '1 / -1' }}>Aucun contact d&apos;urgence</div>
          ) : (
            contacts.map((c) => {
              const meta = CATEGORIES[c.category] ?? { label: c.category, icon: '📞', color: '#64748b', bg: '#f1f5f9' };
              return (
                <div key={c.id} className="card" style={{ padding: 18, borderLeft: `4px solid ${meta.color}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span className="badge" style={{ background: meta.bg, color: meta.color }}>{meta.icon} {meta.label}</span>
                    {c.isDuty && <span className="badge badge-warning">● ASTREINTE</span>}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{c.title}</div>
                  {c.contactName && <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>👤 {c.contactName}</div>}
                  <div style={{ marginTop: 10, fontSize: 15, fontWeight: 700 }}>
                    <a href={`tel:${c.phone}`} style={{ color: 'var(--primary)', textDecoration: 'none' }}>📞 {c.phone}</a>
                  </div>
                  {c.notes && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>{c.notes}</div>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Modifier</button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => handleDelete(c)}>Supprimer</button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <Modal open={formOpen} title={editing ? 'Modifier le contact' : 'Nouveau contact SST / urgence'} onClose={() => setFormOpen(false)}>
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Libellé *</label>
            <input className="form-input" required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Catégorie</label>
            <select className="form-input" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Nom du référent</label>
            <input className="form-input" value={form.contactName} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Téléphone *</label>
            <input className="form-input" required value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Magasin (optionnel)</label>
            <select className="form-input" value={form.storeId} onChange={(e) => setForm((f) => ({ ...f, storeId: e.target.value }))}>
              <option value="">Tous les magasins</option>
              {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Notes</label>
            <textarea className="form-input" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={form.isDuty} onChange={(e) => setForm((f) => ({ ...f, isDuty: e.target.checked }))} /> Astreinte en cours</label>
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" onClick={() => setFormOpen(false)}>Annuler</button>
            <button type="submit" className="btn btn-primary">{editing ? 'Enregistrer' : 'Créer'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
