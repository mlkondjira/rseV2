/* ===================================================================
   pages/absences.js — Gestion des imprévus, retards & absences terrain
   =================================================================== */

let _absencesFilter = { status: '', type: '', storeId: '', page: 1 };
let _allAbsences = [];

async function renderAbsences() {
  el('topbar-title').textContent = 'Imprévus & Absences';
  el('topbar-actions').innerHTML = `
    <button class="btn btn-secondary btn-sm" id="btn-refresh-absences">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
      Actualiser
    </button>
  `;

  el('btn-refresh-absences').onclick = loadAbsencesData;

  const container = el('page-container');
  container.innerHTML = `
    <!-- En-tête statistiques -->
    <div class="stats-grid" id="absences-stats-grid" style="margin-bottom: 24px;">
      <div class="stat-card">
        <div class="stat-icon" style="background: var(--danger-bg); color: var(--danger);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
        </div>
        <div>
          <div class="stat-value" id="stat-pending">—</div>
          <div class="stat-label">En attente de prise en compte</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon" style="background: var(--warning-bg); color: var(--warning);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
        </div>
        <div>
          <div class="stat-value" id="stat-lates">—</div>
          <div class="stat-label">Retards signalés</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon" style="background: var(--info-bg); color: var(--info);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
        </div>
        <div>
          <div class="stat-value" id="stat-absences">—</div>
          <div class="stat-label">Absences déclarées</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon" style="background: var(--success-bg); color: var(--success);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </div>
        <div>
          <div class="stat-value" id="stat-acknowledged">—</div>
          <div class="stat-label">Pris en compte / Traités</div>
        </div>
      </div>
    </div>

    <!-- Filtres & Tableau -->
    <div class="card">
      <div class="card-header" style="flex-wrap: wrap; gap: 12px;">
        <span class="card-title">Signalements des équipes</span>
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <select id="filter-absence-status" class="input input-sm" style="width: auto;">
            <option value="">Tous les statuts</option>
            <option value="pending">En attente (Action requise)</option>
            <option value="acknowledged">Pris en compte</option>
            <option value="justified">Justifié</option>
            <option value="rejected">Rejeté / Non justifié</option>
          </select>

          <select id="filter-absence-type" class="input input-sm" style="width: auto;">
            <option value="">Tous les motifs</option>
            <option value="late">⏱️ Retard</option>
            <option value="illness">🤒 Maladie</option>
            <option value="transport">🚆 Transport</option>
            <option value="family_emergency">🏠 Urgence familiale</option>
            <option value="other">⚠️ Autre</option>
          </select>
        </div>
      </div>

      <div class="table-container" style="min-height: 250px;">
        <table class="table" id="absences-table">
          <thead>
            <tr>
              <th>Salarié</th>
              <th>Magasin & Rayon</th>
              <th>Motif</th>
              <th>Date & Heure</th>
              <th>Durée / Retard</th>
              <th>Commentaire</th>
              <th>Statut</th>
              <th style="text-align: right;">Action</th>
            </tr>
          </thead>
          <tbody id="absences-tbody">
            <tr><td colspan="8" style="text-align:center; padding: 40px; color: var(--text-muted);"><div class="spinner spinner-dark" style="margin: 0 auto 12px;"></div> Chargement des signalements…</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `;

  el('filter-absence-status').onchange = (e) => {
    _absencesFilter.status = e.target.value;
    loadAbsencesData();
  };

  el('filter-absence-type').onchange = (e) => {
    _absencesFilter.type = e.target.value;
    loadAbsencesData();
  };

  await loadAbsencesData();
}

async function loadAbsencesData() {
  const tbody = el('absences-tbody');
  try {
    const res = await ApiAbsences.list(_absencesFilter);
    _allAbsences = res.items || [];

    // Mettre à jour les compteurs statistiques
    let pendingCount = 0;
    let lateCount = 0;
    let absenceCount = 0;
    let ackCount = 0;

    _allAbsences.forEach(a => {
      if (a.status === 'pending') pendingCount++;
      if (a.type === 'late') lateCount++;
      else absenceCount++;
      if (a.status === 'acknowledged' || a.status === 'justified') ackCount++;
    });

    if (el('stat-pending')) el('stat-pending').textContent = pendingCount;
    if (el('stat-lates')) el('stat-lates').textContent = lateCount;
    if (el('stat-absences')) el('stat-absences').textContent = absenceCount;
    if (el('stat-acknowledged')) el('stat-acknowledged').textContent = ackCount;

    if (_allAbsences.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding: 48px; color: var(--text-muted);">
            <div style="font-size: 32px; margin-bottom: 8px;">🎉</div>
            <div style="font-weight: 500;">Aucun signalement d'imprévu</div>
            <div style="font-size: 13px;">Toutes les équipes sont présentes et à jour.</div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = _allAbsences.map(item => {
      const user = item.user || {};
      const store = item.store || {};
      const dept = item.department || {};
      const initials = ((user.first_name?.[0] || '') + (user.last_name?.[0] || '')).toUpperCase() || 'EMP';
      const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.employee_number || 'Salarié';
      const createdDate = new Date(item.created_at).toLocaleString('fr-FR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
      });

      return `
        <tr style="${item.status === 'pending' ? 'background: var(--danger-bg);' : ''}">
          <td>
            <div style="display:flex; align-items:center; gap: 10px;">
              <div class="user-avatar" style="width:34px; height:34px; font-size:12px; background: var(--surface-hover); color: var(--text-secondary);">
                ${initials}
              </div>
              <div>
                <div style="font-weight: 600; color: var(--text);">${escapeHtml(fullName)}</div>
                <div style="font-size: 11px; color: var(--text-muted);">${escapeHtml(user.employee_number || '')} · ${escapeHtml(user.job_title || 'Équipe')}</div>
              </div>
            </div>
          </td>
          <td>
            <div style="font-weight: 500;">${escapeHtml(store.name || 'Magasin')}</div>
            <div style="font-size: 11px; color: var(--text-muted);">${escapeHtml(dept.name || 'Tout le magasin')}</div>
          </td>
          <td>${getAbsenceTypeBadge(item.type)}</td>
          <td style="font-size: 13px; color: var(--text-muted);">${createdDate}</td>
          <td>
            ${item.type === 'late' && item.estimated_delay_minutes 
              ? `<span style="font-weight: 700; color: #d97706;">+${item.estimated_delay_minutes} min</span>` 
              : `<span style="color: var(--text-muted); font-size: 12px;">Journée</span>`}
          </td>
          <td>
            <div style="max-width: 220px; font-size: 13px; color: var(--text); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;" title="${escapeHtml(item.reason || 'Aucun commentaire')}">
              ${escapeHtml(item.reason || '—')}
            </div>
            ${item.manager_note ? `<div style="font-size: 11px; color: var(--text-muted); font-style: italic;">Note: ${escapeHtml(item.manager_note)}</div>` : ''}
          </td>
          <td>${getAbsenceStatusBadge(item.status)}</td>
          <td style="text-align: right;">
            ${item.status === 'pending' ? `
              <button class="btn btn-primary btn-sm" onclick="quickAcknowledgeAbsence('${item.id}')" title="Marquer comme vu et pris en compte">
                ✓ Pris en compte
              </button>
            ` : `
              <button class="btn btn-ghost btn-sm" onclick="openAbsenceDetailModal('${item.id}')">
                Gérer
              </button>
            `}
          </td>
        </tr>
      `;
    }).join('');

  } catch (err) {
    console.error('Erreur chargement absences:', err);
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color: #ef4444; padding: 24px;">Erreur : ${escapeHtml(err.message)}</td></tr>`;
  }
}

function getAbsenceTypeBadge(type) {
  switch (type) {
    case 'late':
      return `<span class="badge badge-warning">⏱️ Retard</span>`;
    case 'illness':
      return `<span class="badge badge-danger">🤒 Maladie</span>`;
    case 'transport':
      return `<span class="badge badge-info">🚆 Transport</span>`;
    case 'family_emergency':
      return `<span class="badge" style="background: var(--primary-light); color: var(--primary-dark);">🏠 Famille</span>`;
    default:
      return `<span class="badge badge-neutral">⚠️ Imprévu</span>`;
  }
}

function getAbsenceStatusBadge(status) {
  switch (status) {
    case 'pending':
      return `<span class="badge badge-danger">● À traiter</span>`;
    case 'acknowledged':
      return `<span class="badge badge-info">Pris en compte</span>`;
    case 'justified':
      return `<span class="badge badge-success">✓ Justifié</span>`;
    case 'rejected':
      return `<span class="badge badge-neutral">Non justifié</span>`;
    default:
      return `<span class="badge">${escapeHtml(status)}</span>`;
  }
}

async function quickAcknowledgeAbsence(id) {
  try {
    await ApiAbsences.updateStatus(id, 'acknowledged');
    showToast('Signalement marqué comme pris en compte', 'success');
    await loadAbsencesData();
  } catch (err) {
    showToast(`Erreur : ${err.message}`, 'error');
  }
}

function openAbsenceDetailModal(id) {
  const item = _allAbsences.find(a => a.id === id);
  if (!item) return;

  const user = item.user || {};
  const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.employee_number;

  openModal(`Signalement : ${fullName}`, `
    <div style="display:flex; flex-direction:column; gap: 16px;">
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; background: var(--bg); padding: 12px; border-radius: 8px;">
        <div><strong>Type :</strong> ${getAbsenceTypeBadge(item.type)}</div>
        <div><strong>Statut actuel :</strong> ${getAbsenceStatusBadge(item.status)}</div>
        <div><strong>Téléphone :</strong> ${escapeHtml(user.phone || 'Non renseigné')}</div>
        <div><strong>Retard estimé :</strong> ${item.estimated_delay_minutes ? item.estimated_delay_minutes + ' min' : 'Journée entière'}</div>
      </div>

      <div>
        <label style="font-weight: 600; font-size: 13px; display:block; margin-bottom: 4px;">Motif de l'employé :</label>
        <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px; font-size: 13px; color: var(--text-secondary);">
          ${escapeHtml(item.reason || 'Aucun motif écrit renseigné.')}
        </div>
      </div>

      <div>
        <label for="modal-manager-note" style="font-weight: 600; font-size: 13px; display:block; margin-bottom: 4px;">Note interne (Responsable / RH) :</label>
        <textarea id="modal-manager-note" class="input" rows="3" placeholder="Ex: Remplaçant contacté, certificat médical en attente...">${escapeHtml(item.manager_note || '')}</textarea>
      </div>

      <div style="display:flex; gap: 10px; justify-content: flex-end; margin-top: 10px;">
        <button class="btn btn-secondary" onclick="updateAbsenceModalAction('${item.id}', 'rejected')">Rejeter / Non justifié</button>
        <button class="btn btn-secondary" onclick="updateAbsenceModalAction('${item.id}', 'justified')">Marquer Justifié</button>
        <button class="btn btn-primary" onclick="updateAbsenceModalAction('${item.id}', 'acknowledged')">Pris en compte</button>
      </div>
    </div>
  `);
}

async function updateAbsenceModalAction(id, newStatus) {
  const note = el('modal-manager-note')?.value;
  try {
    await ApiAbsences.updateStatus(id, newStatus, note);
    closeModal();
    showToast('Statut mis à jour avec succès', 'success');
    await loadAbsencesData();
  } catch (err) {
    showToast(`Erreur : ${err.message}`, 'error');
  }
}
