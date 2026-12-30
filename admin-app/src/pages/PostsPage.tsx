import React, { useCallback, useEffect, useState } from 'react';
import { ApiOrg, ApiPosts } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/useAuth';
import { useToast } from '../context/ToastContext';
import type { OrgData, PostItem, PostScope } from '../types';
import { formatRelative, scopeLabel } from '../utils/format';

export function PostsPage() {
  const { isHrAdmin } = useAuth();
  const { showToast } = useToast();
  const [org, setOrg] = useState<OrgData>({ stores: [], departments: [] });
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [scopeFilter, setScopeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    scope: 'company' as PostScope,
    storeId: '',
    departmentId: '',
    title: '',
    body: '',
    isUrgent: false,
    isPinned: false,
    requiresAcknowledgement: false,
  });

  const [statsModal, setStatsModal] = useState<{ title: string; viewedCount: number; audienceCount: number; readPercent: number } | null>(null);
  const [ackModal, setAckModal] = useState<{
    postTitle?: string;
    complianceRate: number;
    signedCount: number;
    pendingCount: number;
    totalAudience: number;
    signed: Array<{ firstName: string; lastName: string; employeeNumber: string; deptName?: string; storeName?: string; acknowledgedAt: string }>;
    pending: Array<{ firstName: string; lastName: string; employeeNumber: string; deptName?: string; storeName?: string; phone?: string }>;
  } | null>(null);
  const [pollModal, setPollModal] = useState<{
    title: string;
    totalVotes: number;
    isExpired: boolean;
    options: Array<{ id: string; text: string; voteCount: number; percentage: number }>;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orgRes, feedRes] = await Promise.all([
        ApiOrg.get(),
        ApiPosts.feed({ limit: 30, scope: scopeFilter || undefined }),
      ]);
      setOrg(orgRes);
      setPosts(feedRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, [scopeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.body.trim()) {
      showToast('Le message est obligatoire.', 'error');
      return;
    }
    try {
      await ApiPosts.create({
        scope: form.scope,
        storeId: form.scope !== 'company' ? form.storeId || undefined : undefined,
        departmentId: form.scope === 'team' ? form.departmentId || undefined : undefined,
        title: form.title.trim() || undefined,
        body: form.body.trim(),
        isUrgent: form.isUrgent,
        isPinned: form.isPinned,
        requiresAcknowledgement: form.requiresAcknowledgement,
      });
      showToast('Publication envoyée', 'success');
      setCreateOpen(false);
      setForm({ scope: 'company', storeId: '', departmentId: '', title: '', body: '', isUrgent: false, isPinned: false, requiresAcknowledgement: false });
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur de publication', 'error');
    }
  }

  async function openStats(post: PostItem) {
    try {
      const stats = await ApiPosts.getStats(post.id);
      setStatsModal({ title: post.title || 'Statistiques de lecture', ...stats });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur stats', 'error');
    }
  }

  async function openAcknowledgements(post: PostItem) {
    try {
      const data = await ApiPosts.getAcknowledgements(post.id);
      setAckModal({ ...data, postTitle: data.postTitle || post.title || 'Note de service' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement signatures', 'error');
    }
  }

  async function openPollResults(post: PostItem) {
    try {
      const data = await ApiPosts.getPollResults(post.id);
      setPollModal({ title: post.title || 'Résultats du sondage', ...data });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur chargement sondage', 'error');
    }
  }

  return (
    <div>
      <div className="toolbar">
        <select className="filter-select" value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)}>
          <option value="">Toutes les portées</option>
          <option value="company">Entreprise</option>
          <option value="store">Magasin</option>
          <option value="team">Équipe / Rayon</option>
        </select>
        <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setCreateOpen(true)}>
          + Nouvelle publication
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading ? (
          <div className="loading-state"><div className="spinner spinner-dark" /> Chargement…</div>
        ) : posts.length === 0 ? (
          <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>Aucune publication</div>
        ) : (
          posts.map((post) => (
            <div key={post.id} className="card" style={{ padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    {(post.isUrgent || post.is_urgent) && <span className="badge badge-danger">🔴 Urgent</span>}
                    {(post.isPinned || post.is_pinned) && <span className="badge badge-warning">📌 Épinglé</span>}
                    {(post.requiresAcknowledgement || post.requires_acknowledgement) && <span className="badge badge-info">🛡️ Consigne obligatoire</span>}
                    {post.poll && <span className="badge badge-info">📊 Sondage ({post.poll.totalVotes ?? 0})</span>}
                    <span className="badge badge-neutral">{scopeLabel(post.scope)}</span>
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{post.title || '(Sans titre)'}</div>
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{post.body}</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
                  {post.poll && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPollResults(post)}>
                      📊 Sondage ({post.poll.totalVotes ?? 0})
                    </button>
                  )}
                  {(post.requiresAcknowledgement || post.requires_acknowledgement) && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAcknowledgements(post)}>
                      📋 Signatures ({post.acknowledgementsCount ?? 0})
                    </button>
                  )}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => openStats(post)}>Stats</button>
                </div>
              </div>
              <div style={{ marginTop: 10, fontSize: 13, color: 'var(--text-muted)' }}>
                {post.author?.name || '—'} · {formatRelative(post.publishedAt || post.published_at)}
                {post.media?.length ? ` · 📎 ${post.media.length} pièce(s)` : ''}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal open={createOpen} title="Nouvelle publication" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group">
            <label className="form-label">Portée</label>
            <select className="form-input" value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as PostScope }))}>
              <option value="company">🏢 Toute l&apos;entreprise</option>
              {isHrAdmin && <option value="store">🏬 Un magasin</option>}
              <option value="team">👥 Une équipe</option>
            </select>
          </div>
          {form.scope !== 'company' && (
            <div className="form-group">
              <label className="form-label">Magasin</label>
              <select className="form-input" value={form.storeId} onChange={(e) => setForm((f) => ({ ...f, storeId: e.target.value, departmentId: '' }))}>
                <option value="">— Sélectionner —</option>
                {org.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}
          {form.scope === 'team' && (
            <div className="form-group">
              <label className="form-label">Rayon / Équipe</label>
              <select className="form-input" value={form.departmentId} onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}>
                <option value="">— Sélectionner —</option>
                {org.departments.filter((d) => !form.storeId || d.storeId === form.storeId).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Titre</label>
            <input className="form-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Message *</label>
            <textarea className="form-input" rows={5} required value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <label><input type="checkbox" checked={form.isUrgent} onChange={(e) => setForm((f) => ({ ...f, isUrgent: e.target.checked }))} /> Urgent</label>
            <label><input type="checkbox" checked={form.isPinned} onChange={(e) => setForm((f) => ({ ...f, isPinned: e.target.checked }))} /> Épingler</label>
            <label><input type="checkbox" checked={form.requiresAcknowledgement} onChange={(e) => setForm((f) => ({ ...f, requiresAcknowledgement: e.target.checked }))} /> Signature obligatoire</label>
          </div>
          <div className="modal-footer" style={{ padding: 0 }}>
            <button type="button" className="btn btn-outline" onClick={() => setCreateOpen(false)}>Annuler</button>
            <button type="submit" className="btn btn-primary">Publier</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(statsModal)} title={statsModal?.title ?? 'Statistiques'} onClose={() => setStatsModal(null)}>
        {statsModal && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div style={{ textAlign: 'center', padding: 20, background: 'var(--bg)', borderRadius: 10 }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--primary)' }}>{statsModal.viewedCount} / {statsModal.audienceCount}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Salariés ayant vu</div>
            </div>
            <div style={{ textAlign: 'center', padding: 20, background: 'var(--bg)', borderRadius: 10 }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--success)' }}>{statsModal.readPercent}%</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Taux de lecture</div>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={Boolean(ackModal)} title="Suivi des signatures obligatoires" large onClose={() => setAckModal(null)}>
        {ackModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: '#f8fafc', borderRadius: 12, padding: 16, border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Consigne : {ackModal.postTitle}</div>
                <div style={{ fontSize: 24, fontWeight: 800 }}>{ackModal.complianceRate}% <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-muted)' }}>de conformité</span></div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{ackModal.signedCount} signés sur {ackModal.totalAudience} salariés ciblés</div>
              </div>
              <div style={{ width: 140, height: 12, background: '#e2e8f0', borderRadius: 6, overflow: 'hidden' }}>
                <div style={{ width: `${ackModal.complianceRate}%`, height: '100%', background: ackModal.complianceRate >= 80 ? '#10b981' : '#f59e0b' }} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div className="card" style={{ margin: 0 }}>
                <div style={{ padding: '10px 14px', fontWeight: 700, color: '#047857', borderBottom: '1px solid var(--border)' }}>✓ Signés ({ackModal.signedCount})</div>
                <div style={{ maxHeight: 240, overflowY: 'auto', padding: 8 }}>
                  {ackModal.signed.length === 0 ? (
                    <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Aucune signature</div>
                  ) : ackModal.signed.map((u) => (
                    <div key={u.employeeNumber} style={{ padding: '6px 8px', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                      <strong>{u.firstName} {u.lastName}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{u.employeeNumber} · {u.deptName || u.storeName || ''}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card" style={{ margin: 0 }}>
                <div style={{ padding: '10px 14px', fontWeight: 700, color: '#b91c1c', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>⚠️ En attente ({ackModal.pendingCount})</span>
                  {ackModal.pendingCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        const list = ackModal.pending.map((p) => `${p.firstName} ${p.lastName} (${p.phone || p.employeeNumber})`).join('\n');
                        navigator.clipboard?.writeText(list);
                        showToast('Liste copiée dans le presse-papier', 'success');
                      }}
                    >
                      Copier
                    </button>
                  )}
                </div>
                <div style={{ maxHeight: 240, overflowY: 'auto', padding: 8 }}>
                  {ackModal.pending.length === 0 ? (
                    <div style={{ padding: 16, textAlign: 'center', color: '#10b981', fontSize: 13, fontWeight: 600 }}>🎉 100 % signé !</div>
                  ) : ackModal.pending.map((u) => (
                    <div key={u.employeeNumber} style={{ padding: '6px 8px', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                      <strong>{u.firstName} {u.lastName}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{u.phone || u.employeeNumber}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(pollModal)} title={pollModal?.title ?? 'Résultats du sondage'} onClose={() => setPollModal(null)}>
        {pollModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              {pollModal.totalVotes} vote{pollModal.totalVotes > 1 ? 's' : ''} · {pollModal.isExpired ? 'Terminé' : 'En cours'}
            </div>
            {pollModal.options.map((opt) => (
              <div key={opt.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                  <span style={{ fontWeight: 600 }}>{opt.text}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{opt.percentage}% ({opt.voteCount})</span>
                </div>
                <div style={{ height: 10, background: '#e2e8f0', borderRadius: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${opt.percentage}%`, height: '100%', background: 'var(--primary)' }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
