/* ===================================================================
   ui.js — Utilitaires d'interface partagés
   =================================================================== */

// ---------- Toast notifications ----------
function showToast(message, type = 'default', duration = 4000) {
  const container = document.getElementById('toasts');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icons = {
    success: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
    error: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warning: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    default: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  };

  toast.innerHTML = (icons[type] || icons.default) + `<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateX(20px)'; toast.style.transition = '0.3s'; setTimeout(() => toast.remove(), 300); }, duration);
}

// ---------- Modal ----------
let _modalCleanup = null;

function openModal(title, bodyHTML, opts = {}) {
  if (_modalCleanup) { _modalCleanup(); _modalCleanup = null; }
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHTML;
  const box = document.getElementById('modal-box');
  box.className = 'modal-box' + (opts.large ? ' modal-lg' : '');
  document.getElementById('modal-overlay').classList.remove('hidden');
  if (opts.onOpen) opts.onOpen();
  if (opts.cleanup) _modalCleanup = opts.cleanup;
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  if (_modalCleanup) { _modalCleanup(); _modalCleanup = null; }
}

// ---------- Confirm dialog ----------
function confirm(message, opts = {}) {
  return new Promise((resolve) => {
    const html = `
      <p style="font-size:15px;color:var(--text-secondary);line-height:1.6;margin-bottom:24px;">${escapeHtml(message)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button class="btn btn-outline" id="confirm-cancel">Annuler</button>
        <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${escapeHtml(opts.okLabel || 'Confirmer')}</button>
      </div>`;
    openModal(opts.title || 'Confirmation', html);
    document.getElementById('confirm-ok').onclick = () => { closeModal(); resolve(true); };
    document.getElementById('confirm-cancel').onclick = () => { closeModal(); resolve(false); };
  });
}

// ---------- Format helpers ----------
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatRelative(iso) {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 60) return 'À l\'instant';
  if (diff < 3600) return `Il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `Il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 604800) return `Il y a ${Math.floor(diff / 86400)} j`;
  return formatDate(iso);
}

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / 1048576).toFixed(1)} Mo`;
}

function roleLabel(role) {
  return { hr_admin: 'Admin RH', store_manager: 'Manager', employee: 'Employé' }[role] || role;
}

function statusBadge(status) {
  const map = {
    active: '<span class="badge badge-success">Actif</span>',
    suspended: '<span class="badge badge-warning">Suspendu</span>',
    offboarded: '<span class="badge badge-danger">Hors effectifs</span>',
  };
  return map[status] || `<span class="badge badge-neutral">${escapeHtml(status)}</span>`;
}

function scopeLabel(scope) {
  return { company: '🏢 Entreprise', store: '🏬 Magasin', team: '👥 Rayon / Équipe' }[scope] || scope;
}

function getInitials(firstName, lastName) {
  return ((firstName?.[0] || '') + (lastName?.[0] || '')).toUpperCase() || '?';
}

// ---------- DOM helpers ----------
function el(id) { return document.getElementById(id); }

function setHtml(id, html) { const e = el(id); if (e) e.innerHTML = html; }

function show(id) { const e = el(id); if (e) e.classList.remove('hidden'); }
function hide(id) { const e = el(id); if (e) e.classList.add('hidden'); }

function setLoading(btnId, textId, spinnerId, loading) {
  const btn = el(btnId);
  if (btn) btn.disabled = loading;
  if (textId) { const t = el(textId); if (t) t.textContent = loading ? 'Chargement…' : (t.dataset.orig || t.textContent); }
  if (spinnerId) { loading ? show(spinnerId) : hide(spinnerId); }
}

// ---------- Pagination renderer ----------
function renderPagination(containerId, { page, total, limit }, onPage) {
  const container = el(containerId);
  if (!container) return;
  const totalPages = Math.ceil(total / limit);
  if (totalPages <= 1) { container.innerHTML = ''; return; }
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);

  let btns = '';
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) {
      btns += `<button class="page-btn ${p === page ? 'active' : ''}" data-p="${p}">${p}</button>`;
    } else if (Math.abs(p - page) === 2) {
      btns += `<span style="padding:0 4px;color:var(--text-muted)">…</span>`;
    }
  }

  container.innerHTML = `
    <div class="pagination">
      <span class="pagination-info">${from}–${to} sur ${total}</span>
      <div class="pagination-btns">
        <button class="page-btn" data-p="${page - 1}" ${page === 1 ? 'disabled' : ''}>‹</button>
        ${btns}
        <button class="page-btn" data-p="${page + 1}" ${page === totalPages ? 'disabled' : ''}>›</button>
      </div>
    </div>`;

  container.querySelectorAll('[data-p]').forEach(btn => {
    btn.addEventListener('click', () => { const p = parseInt(btn.dataset.p); if (p >= 1 && p <= totalPages) onPage(p); });
  });
}

function renderCursorPagination(containerId, { page, hasPrevious, hasNext }, onPage) {
  const container = el(containerId);
  if (!container) return;
  if (!hasPrevious && !hasNext) { container.innerHTML = ''; return; }
  container.innerHTML = `
    <div class="pagination">
      <span class="pagination-info">Page ${page}</span>
      <div class="pagination-btns">
        <button class="page-btn" data-dir="previous" ${hasPrevious ? '' : 'disabled'} aria-label="Page précédente">‹</button>
        <button class="page-btn" data-dir="next" ${hasNext ? '' : 'disabled'} aria-label="Page suivante">›</button>
      </div>
    </div>`;
  container.querySelectorAll('[data-dir]').forEach((button) => {
    button.addEventListener('click', () => onPage(button.dataset.dir));
  });
}

// ---------- Loading placeholders ----------
function skeletonRows(cols = 5, rows = 5) {
  const cells = Array(cols).fill('<td><div style="height:14px;background:#f1f5f9;border-radius:4px;animation:shimmer 1.5s infinite"></div></td>').join('');
  return Array(rows).fill(`<tr>${cells}</tr>`).join('');
}

// ---------- Toggle password visibility ----------
function initToggleEye(inputId, btnId) {
  const input = el(inputId);
  const btn = el(btnId);
  if (!input || !btn) return;
  btn.addEventListener('click', () => {
    input.type = input.type === 'password' ? 'text' : 'password';
    btn.title = input.type === 'password' ? 'Afficher' : 'Masquer';
  });
}

// ---------- Week helpers ----------
function getMondayOf(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function isoMonday(date = new Date()) {
  const d = getMondayOf(date);
  return d.toISOString().split('T')[0];
}

function weekLabel(weekStart) {
  const d = new Date(weekStart);
  const end = new Date(d);
  end.setDate(d.getDate() + 6);
  return `Semaine du ${formatDate(d.toISOString())} au ${formatDate(end.toISOString())}`;
}
