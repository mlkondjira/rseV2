/* ===================================================================
   pages/audit.js — Journal d'audit (Admin RH uniquement)
   =================================================================== */

let _auditState = { page: 1, limit: 25, action: '', cursors: [null], nextCursor: null };

const ACTION_LABELS = {
  'user.created': '👤 Compte créé',
  'user.updated': '✏️ Compte modifié',
  'user.status_changed': '🔄 Statut changé',
  'user.password_reset': '🔑 MDP réinitialisé',
  'user.unlocked': '🔓 Compte déverrouillé',
  'users.imported': '📥 Import CSV',
  'post.created': '📢 Publication créée',
  'schedule.created': '📅 Planning créé',
  'schedule.updated': '✏️ Planning modifié',
  'schedule.deleted': '🗑 Planning supprimé',
  'auth.login_failed': '🔐 Connexion échouée',
  'auth.login_denied': '🚫 Connexion refusée',
  'auth.account_locked': '🔒 Compte bloqué',
  'users.imported': '📥 Import CSV',
  'post.acknowledged': '✅ Consigne accusée réception',
  'absence.reported': '⏱️ Absence signalée',
  'shift.swap_requested': '🔄 Échange demandé',
  'shift.swap_decided': '🔄 Échange traité',
};

async function renderAudit() {
  el('topbar-title').textContent = 'Journal d\'audit';
  el('topbar-actions').innerHTML = `
    <button class="btn btn-outline btn-sm" id="audit-export-btn">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
      Exporter CSV
    </button>`;

  const actionOpts = Object.entries(ACTION_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

  el('page-container').innerHTML = `
    <div class="toolbar">
      <select class="filter-select" id="audit-action-filter">
        <option value="">Toutes les actions</option>
        ${actionOpts}
      </select>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date & heure</th>
              <th>Action</th>
              <th>Auteur</th>
              <th>Cible</th>
              <th>Détails</th>
            </tr>
          </thead>
          <tbody id="audit-tbody">${skeletonRows(5, 8)}</tbody>
        </table>
      </div>
      <div id="audit-pagination"></div>
    </div>`;

  el('audit-action-filter').addEventListener('change', (e) => {
    _auditState.action = e.target.value;
    _auditState.page = 1;
    _auditState.cursors = [null];
    _auditState.nextCursor = null;
    loadAudit();
  });

  el('audit-export-btn').addEventListener('click', () => exportAuditCsv());

  await loadAudit();
}

async function loadAudit() {
  el('audit-tbody').innerHTML = skeletonRows(5, 8);
  try {
    const data = await ApiAudit.list({
      cursor: _auditState.cursors[_auditState.page - 1] || undefined,
      limit: _auditState.limit,
      action: _auditState.action || undefined,
    });
    const logs = data.items ?? [];
    _auditState.nextCursor = data.nextCursor;

    if (!logs.length) {
      el('audit-tbody').innerHTML = `<tr><td colspan="5"><div class="empty-state">
        <div class="empty-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>
        <div class="empty-title">Aucun événement</div>
        <div class="empty-desc">Le journal d'audit est vide ou aucun résultat ne correspond à vos filtres</div>
      </div></td></tr>`;
      el('audit-pagination').innerHTML = ''; return;
    }

    el('audit-tbody').innerHTML = logs.map(log => {
      const ts = log.createdAt || log.created_at;
      const actor = log.actor?.employeeNumber || '—';
      const target = log.targetId || '—';
      const action = log.action;
      const label = ACTION_LABELS[action] || action;
      const meta = log.metadata;
      const metaStr = meta ? Object.entries(meta).slice(0, 3).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') : '';
      return `<tr>
        <td style="white-space:nowrap;">
          <div style="font-size:13px;font-weight:500;">${formatDate(ts)}</div>
          <div class="td-muted">${new Date(ts).toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' })}</div>
        </td>
        <td><span style="font-size:13px;">${escapeHtml(label)}</span></td>
        <td class="td-muted">${escapeHtml(actor)}</td>
        <td class="td-muted">${escapeHtml(target)}</td>
        <td class="td-muted" style="font-size:12px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(metaStr)}">${escapeHtml(metaStr || '—')}</td>
      </tr>`;
    }).join('');

    renderCursorPagination('audit-pagination', {
      page: _auditState.page,
      hasPrevious: _auditState.page > 1,
      hasNext: !!_auditState.nextCursor,
    }, (direction) => {
      if (direction === 'previous') _auditState.page--;
      else if (_auditState.nextCursor) {
        _auditState.cursors[_auditState.page] = _auditState.nextCursor;
        _auditState.page++;
      }
      loadAudit();
    });
  } catch (e) {
    el('audit-tbody').innerHTML = `<tr><td colspan="5"><div class="alert alert-error" style="margin:16px;">Erreur : ${escapeHtml(e.message)}</div></td></tr>`;
  }
}

async function exportAuditCsv() {
  showToast('Export en cours…', 'default');
  try {
    const logs = [];
    let cursor;
    for (let page = 0; page < 50; page++) {
      const data = await ApiAudit.list({ cursor, limit: 100, action: _auditState.action || undefined });
      logs.push(...(data.items ?? []));
      cursor = data.nextCursor;
      if (!cursor) break;
    }
    const rows = [['Date', 'Heure', 'Action', 'Auteur', 'Cible', 'Détails']];
    logs.forEach(log => {
      const ts = new Date(log.createdAt || log.created_at);
      const meta = log.metadata || log.meta;
      rows.push([
        ts.toLocaleDateString('fr-FR'),
        ts.toLocaleTimeString('fr-FR'),
        log.action,
        log.actor?.employeeNumber || '—',
        log.targetId || '—',
        meta ? JSON.stringify(meta) : '—',
      ]);
    });
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `audit-log-${new Date().toISOString().split('T')[0]}.csv`; a.click();
    URL.revokeObjectURL(url);
    showToast('Export téléchargé', 'success');
  } catch (e) { showToast(e.message, 'error'); }
}
