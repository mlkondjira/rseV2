/* ===================================================================
   pages/schedules.js — Plannings & Gestion des Shifts terrain (Phase 3)
   =================================================================== */

let _schedState = {
  activeTab: 'shifts', // 'shifts' | 'swaps' | 'documents'
  weekStart: null,
  storeId: '',
  departmentId: '',
  org: null,
  users: [],
};

async function renderSchedules() {
  _schedState.weekStart = _schedState.weekStart || isoMonday();

  try {
    const [org, firstUsersPage] = await Promise.all([
      ApiOrg.get(),
      ApiUsers.directory({ page: 1, limit: 100 }),
    ]);
    const directoryPages = [firstUsersPage];
    for (let page = 2; page <= Math.ceil((firstUsersPage.total || 0) / 100); page++) {
      directoryPages.push(await ApiUsers.directory({ page, limit: 100 }));
    }
    _schedState.org = org;
    _schedState.users = directoryPages.flatMap((page) => page.items ?? []);
  } catch (_) {}

  const org = _schedState.org || { stores: [], departments: [] };
  const storeOpts = org.stores.map(s => `<option value="${s.id}" ${_schedState.storeId === s.id ? 'selected':''}>${escapeHtml(s.name)}</option>`).join('');

  el('topbar-title').textContent = 'Plannings & Shifts';
  updateTopbarActions();

  el('page-container').innerHTML = `
    <!-- Sub-tabs -->
    <div style="display:flex;gap:8px;border-bottom:1px solid var(--border);margin-bottom:20px;">
      <button class="btn btn-ghost btn-sm sched-tab ${_schedState.activeTab === 'shifts' ? 'sched-tab-active' : ''}" data-tab="shifts" style="padding:10px 16px;border-radius:8px 8px 0 0;font-weight:700;">
        📅 Shifts journaliers
      </button>
      <button class="btn btn-ghost btn-sm sched-tab ${_schedState.activeTab === 'swaps' ? 'sched-tab-active' : ''}" data-tab="swaps" style="padding:10px 16px;border-radius:8px 8px 0 0;font-weight:700;">
        🔄 Bourse d'échanges
      </button>
      <button class="btn btn-ghost btn-sm sched-tab ${_schedState.activeTab === 'documents' ? 'sched-tab-active' : ''}" data-tab="documents" style="padding:10px 16px;border-radius:8px 8px 0 0;font-weight:700;">
        📄 Documents hebdomadaires
      </button>
    </div>

    <!-- Filters & Week navigation -->
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <button class="btn btn-outline btn-sm" id="sched-prev">‹ Précédent</button>
        <span style="font-size:15px;font-weight:700;color:var(--text);min-width:180px;text-align:center;" id="sched-week-label">
          ${weekLabel(_schedState.weekStart)}
        </span>
        <button class="btn btn-outline btn-sm" id="sched-next">Suivant ›</button>
      </div>

      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
        ${storeOpts ? `
          <select class="filter-select" id="sched-store-filter" style="margin:0;">
            <option value="">Tous les magasins</option>
            ${storeOpts}
          </select>
        ` : ''}
      </div>
    </div>

    <!-- Tab Content View -->
    <div id="sched-content-view"></div>
  `;

  // Bind tab switches
  el('page-container').querySelectorAll('.sched-tab').forEach(btn => {
    btn.addEventListener('click', (e) => {
      _schedState.activeTab = e.currentTarget.dataset.tab;
      el('page-container').querySelectorAll('.sched-tab').forEach(b => b.classList.remove('sched-tab-active'));
      e.currentTarget.classList.add('sched-tab-active');
      updateTopbarActions();
      loadActiveTab();
    });
  });

  el('sched-prev').addEventListener('click', () => {
    const d = new Date(_schedState.weekStart);
    d.setDate(d.getDate() - 7);
    _schedState.weekStart = d.toISOString().split('T')[0];
    el('sched-week-label').textContent = weekLabel(_schedState.weekStart);
    loadActiveTab();
  });

  el('sched-next').addEventListener('click', () => {
    const d = new Date(_schedState.weekStart);
    d.setDate(d.getDate() + 7);
    _schedState.weekStart = d.toISOString().split('T')[0];
    el('sched-week-label').textContent = weekLabel(_schedState.weekStart);
    loadActiveTab();
  });

  el('sched-store-filter')?.addEventListener('change', (e) => {
    _schedState.storeId = e.target.value;
    loadActiveTab();
  });

  await loadActiveTab();
}

function updateTopbarActions() {
  if (_schedState.activeTab === 'shifts') {
    el('topbar-actions').innerHTML = `
      <button class="btn btn-outline btn-sm" id="sched-import-btn">⬆ Importer CSV</button>
      <button class="btn btn-primary btn-sm" id="sched-action-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Nouveau shift
      </button>`;
    el('sched-import-btn')?.addEventListener('click', openShiftImportModal);
    el('sched-action-btn')?.addEventListener('click', () => openShiftForm());
  } else if (_schedState.activeTab === 'documents') {
    el('topbar-actions').innerHTML = `
      <button class="btn btn-primary btn-sm" id="sched-action-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Nouveau document
      </button>`;
    el('sched-action-btn')?.addEventListener('click', () => openScheduleForm());
  } else {
    el('topbar-actions').innerHTML = '';
  }
}

function openShiftImportModal() {
  const templateUrl = `${new URL(API_BASE).origin}/docs/modele-import-shifts.csv`;
  openModal('Importer des shifts (CSV)', `
    <p style="font-size:14px;color:var(--text-secondary);margin-bottom:14px;">Importez jusqu’à 500 shifts. Le matricule identifie le salarié ; son magasin et son rayon viennent de son profil. <a href="${templateUrl}" download="modele-import-shifts.csv" style="color:var(--primary);font-weight:600;">Télécharger le modèle CSV</a></p>
    <div class="upload-zone" id="shift-import-zone"><div class="upload-zone-title">Glissez votre fichier CSV ici</div><div class="upload-zone-hint">ou <label for="shift-import-file" style="color:var(--primary);cursor:pointer;font-weight:600;">choisissez un fichier</label></div><input type="file" id="shift-import-file" accept=".csv,.txt" style="display:none" /></div>
    <div class="form-hint" style="margin-top:8px;">Colonnes requises : matricule, date (AAAA-MM-JJ), debut et fin (HH:MM). Séparateur ; ou ,</div>
    <div id="shift-import-preview" class="hidden" style="margin-top:14px;"></div><div id="shift-import-error" class="alert alert-error hidden" style="margin-top:12px;"></div>
    <div class="modal-footer" style="padding:0;margin-top:16px;"><button class="btn btn-outline" onclick="closeModal()">Annuler</button><button class="btn btn-outline" id="shift-import-check" disabled>Vérifier</button><button class="btn btn-primary" id="shift-import-do" disabled>Importer</button></div>
  `, { large: true });
  let csv = null;
  let validPreview = false;
  const setFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      csv = String(event.target.result || ''); validPreview = false;
      el('shift-import-zone').querySelector('.upload-zone-title').textContent = `✓ ${file.name} (${formatBytes(file.size)})`;
      el('shift-import-check').disabled = false; el('shift-import-do').disabled = true;
      hide('shift-import-preview'); hide('shift-import-error');
    };
    reader.readAsText(file, 'utf-8');
  };
  el('shift-import-file').addEventListener('change', (event) => setFile(event.target.files[0]));
  const zone = el('shift-import-zone');
  zone.addEventListener('dragover', (event) => { event.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (event) => { event.preventDefault(); zone.classList.remove('drag-over'); setFile(event.dataTransfer.files[0]); });

  el('shift-import-check').addEventListener('click', async () => {
    hide('shift-import-error'); el('shift-import-check').disabled = true; el('shift-import-check').textContent = 'Vérification…';
    try {
      const result = await ApiShifts.importCsv(csv, true);
      validPreview = result.total > 0;
      el('shift-import-preview').innerHTML = `<div class="alert alert-success">✓ ${result.total} shifts valides. Aucun créneau n’a encore été créé.</div><div style="max-height:220px;overflow:auto;"><table style="width:100%;font-size:12px;margin-top:8px;"><thead><tr>${['Ligne','Matricule','Date','Début','Fin','Pause'].map(h => `<th style="padding:6px;text-align:left;">${h}</th>`).join('')}</tr></thead><tbody>${(result.preview || []).map(r => `<tr>${[r.line,r.employeeNumber,r.date,r.startTime,r.endTime,`${r.breakMinutes} min`].map(v => `<td style="padding:6px;">${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${result.total > 10 ? `<div class="form-hint">Aperçu des 10 premières lignes sur ${result.total}.</div>` : ''}`;
      show('shift-import-preview'); el('shift-import-do').disabled = !validPreview;
    } catch (error) {
      const issues = error.details?.errors || [];
      el('shift-import-error').innerHTML = `<strong>${escapeHtml(error.message)}</strong>${issues.length ? `<ul style="margin:8px 0 0;padding-left:20px;">${issues.slice(0,10).map(issue => `<li>Ligne ${escapeHtml(issue.line)} (${escapeHtml(issue.employeeNumber)}) — ${escapeHtml(issue.field)} : ${escapeHtml(issue.message)}</li>`).join('')}</ul>` : ''}`;
      show('shift-import-error'); el('shift-import-do').disabled = true;
    } finally { el('shift-import-check').textContent = 'Vérifier'; el('shift-import-check').disabled = !csv; }
  });
  el('shift-import-do').addEventListener('click', async () => {
    if (!validPreview || !await confirm('Importer tous les shifts de ce fichier ?', { okLabel: 'Importer' })) return;
    el('shift-import-do').disabled = true; el('shift-import-do').textContent = 'Import…';
    try {
      const result = await ApiShifts.importCsv(csv, false);
      closeModal(); showToast(`${result.created} shifts importés avec succès ✓`, 'success'); loadShiftsGrid();
    } catch (error) {
      el('shift-import-error').textContent = error.message; show('shift-import-error');
    } finally { const button = el('shift-import-do'); if (button) { button.textContent = 'Importer'; button.disabled = !validPreview; } }
  });
}

async function loadActiveTab() {
  if (_schedState.activeTab === 'shifts') {
    await loadShiftsGrid();
  } else if (_schedState.activeTab === 'swaps') {
    await loadSwapsList();
  } else {
    await loadDocumentsList();
  }
}

// ---------------------------------------------------------------------------
// TAB 1: Shifts Journaliers
// ---------------------------------------------------------------------------

async function loadShiftsGrid() {
  const container = el('sched-content-view');
  container.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement des créneaux…</div>`;

  try {
    const monday = new Date(_schedState.weekStart);
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);

    const startDate = monday.toISOString().split('T')[0];
    const endDate = sunday.toISOString().split('T')[0];

    const shifts = await ApiShifts.list({
      startDate,
      endDate,
      storeId: _schedState.storeId || undefined,
    });

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      const dayName = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
      days.push({ dateStr, dayName, shifts: shifts.filter(s => s.date === dateStr) });
    }

    container.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:12px;align-items:start;">
        ${days.map(d => `
          <div style="background:var(--surface);border-radius:12px;border:1px solid var(--border);overflow:hidden;">
            <div style="padding:10px 14px;background:var(--bg);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:700;font-size:14px;color:var(--text);text-transform:capitalize;">${d.dayName}</span>
              <span class="badge badge-neutral" style="font-size:11px;">${d.shifts.length}</span>
            </div>
            <div style="padding:10px;display:flex;flex-direction:column;gap:8px;min-height:160px;">
              ${d.shifts.length === 0 ? `
                <div style="padding:24px 0;text-align:center;color:var(--text-muted);font-size:12px;">Aucun shift</div>
              ` : d.shifts.map(s => `
                <div class="card" style="padding:10px;margin:0;border-left:4px solid var(--primary);position:relative;">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;">
                    <div style="font-weight:700;font-size:13px;color:var(--text);">${escapeHtml(s.user?.name || 'Salarié')}</div>
                    ${s.isModified ? '<span class="badge badge-warning" style="font-size:10px;padding:1px 5px;">Modifié</span>' : ''}
                  </div>
                  <div style="font-size:12px;color:var(--primary);font-weight:600;margin-top:2px;">
                    ⏱️ ${s.startTime.slice(0, 5)} - ${s.endTime.slice(0, 5)} ${s.breakMinutes > 0 ? `(${s.breakMinutes}m pause)` : ''}
                  </div>
                  ${s.roleLabel ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">🏷️ ${escapeHtml(s.roleLabel)}</div>` : ''}
                  ${s.deptName ? `<div style="font-size:11px;color:var(--text-muted);">👥 ${escapeHtml(s.deptName)}</div>` : ''}
                  <div style="display:flex;gap:6px;margin-top:6px;justify-content:flex-end;">
                    <button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:11px;" onclick="openShiftForm('${s.id}')">Modifier</button>
                    <button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:11px;color:var(--danger);" onclick="deleteShiftPrompt('${s.id}')">✕</button>
                  </div>
                </div>
              `).join('')}
              <button class="btn btn-outline btn-sm" style="margin-top:4px;font-size:12px;padding:6px;" onclick="openShiftForm(null, '${d.dateStr}')">
                + Ajouter shift
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

// ---------------------------------------------------------------------------
// TAB 2: Bourse d'échange de shifts
// ---------------------------------------------------------------------------

async function loadSwapsList() {
  const container = el('sched-content-view');
  const canDecideSwaps = Auth.isManager();
  container.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement des échanges…</div>`;

  try {
    const swaps = await ApiShifts.listSwaps({ scope: 'managed' });

    if (!swaps.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🔄</div>
          <div class="empty-title">Aucune permutation en attente</div>
          <div class="empty-desc">Toutes les demandes d'échange de shifts entre collègues ont été traitées.</div>
        </div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${swaps.map(sw => `
          <div class="card" style="padding:16px 20px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
              <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                  <span class="badge" style="background:#fef3c7;color:#b45309;font-weight:700;">${canDecideSwaps ? 'Validation Manager Requise' : 'En attente du manager'}</span>
                  <span style="font-size:12px;color:var(--text-muted);">Demandé le ${new Date(sw.createdAt).toLocaleDateString('fr-FR')}</span>
                </div>
                <div style="font-size:15px;font-weight:700;color:var(--text);">
                  ${escapeHtml(sw.requester?.name || 'Demandeur')} ⇄ ${escapeHtml(sw.targetUser?.name || 'Collègue')}
                </div>
                ${sw.reason ? `<div style="font-size:13px;color:var(--text-muted);margin-top:4px;font-style:italic;">« ${escapeHtml(sw.reason)} »</div>` : ''}

                <div style="display:flex;gap:16px;margin-top:10px;font-size:13px;">
                  <div style="background:var(--surface-hover);padding:8px 12px;border-radius:8px;">
                    <strong>Shift initial :</strong> ${sw.requesterShift?.date} (${sw.requesterShift?.startTime?.slice(0, 5)} - ${sw.requesterShift?.endTime?.slice(0, 5)})
                  </div>
                  ${sw.targetShift ? `
                    <div style="background:var(--surface-hover);padding:8px 12px;border-radius:8px;">
                      <strong>Shift proposé :</strong> ${sw.targetShift?.date} (${sw.targetShift?.startTime?.slice(0, 5)} - ${sw.targetShift?.endTime?.slice(0, 5)})
                    </div>
                  ` : ''}
                </div>
                ${sw.targetShift ? `
                  <div style="margin-top:8px;font-size:12px;color:var(--text-secondary);background:var(--bg);padding:8px 10px;border-radius:8px;">
                    Après validation : ${escapeHtml(sw.requester?.name || 'Le demandeur')} prendra le créneau du collègue (${sw.targetShift.date}) ; ${escapeHtml(sw.targetUser?.name || 'Le collègue')} prendra le créneau initial (${sw.requesterShift?.date}). Les deux dates doivent rester dans la même semaine.
                  </div>
                ` : ''}
              </div>

              ${canDecideSwaps ? `<div style="display:flex;gap:8px;align-items:center;">
                <button class="btn btn-success btn-sm" onclick="decideSwapPrompt('${sw.id}', 'approved')">
                  ✓ Valider l'échange
                </button>
                <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger);" onclick="decideSwapPrompt('${sw.id}', 'rejected')">
                  ✕ Refuser
                </button>
              </div>` : '<span style="font-size:13px;color:var(--text-muted);">Consultation RH — décision réservée au manager du magasin</span>'}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function decideSwapPrompt(swapId, status) {
  if (!Auth.isManager()) {
    showToast('Seul le manager du magasin peut décider de cet échange.', 'error');
    return;
  }
  const isApprove = status === 'approved';
  const comment = prompt(isApprove ? 'Commentaire de validation (optionnel) :' : 'Motif du refus (optionnel) :');
  if (comment === null) return; // annulé

  try {
    await ApiShifts.decideSwap(swapId, status, comment.trim() || undefined);
    showToast(isApprove ? 'Échange validé et planning mis à jour ✓' : 'Échange refusé', isApprove ? 'success' : 'info');
    loadSwapsList();
  } catch (err) {
    alert(err.message);
  }
}

// ---------------------------------------------------------------------------
// TAB 3: Documents Hebdomadaires
// ---------------------------------------------------------------------------

async function loadDocumentsList() {
  const container = el('sched-content-view');
  container.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement…</div>`;

  try {
    const data = await ApiSchedules.list({ weekStart: _schedState.weekStart, storeId: _schedState.storeId });
    const schedules = data.schedules ?? data.items ?? data;
    const org = _schedState.org || { stores: [], departments: [] };

    if (!schedules.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
          <div class="empty-title">Aucun document cette semaine</div>
          <div class="empty-desc">Créez un planning global ou diffusez un document PDF pour l'équipe.</div>
          <button class="btn btn-primary" style="margin-top:12px;" onclick="openScheduleForm()">+ Nouveau document</button>
        </div>`;
      return;
    }

    container.innerHTML = schedules.map(s => {
      const store = org.stores.find(st => st.id === s.storeId);
      const dept = org.departments.find(d => d.id === s.departmentId);
      const isPub = s.status === 'published';
      return `<div class="card" style="margin-bottom:12px;">
        <div style="padding:18px 22px;display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
          <div style="flex:1;min-width:200px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <span class="badge ${isPub ? 'badge-success' : 'badge-neutral'}">${isPub ? '✓ Publié' : 'Brouillon'}</span>
              ${s.title ? `<span style="font-size:16px;font-weight:700;">${escapeHtml(s.title)}</span>` : ''}
            </div>
            <div style="font-size:14px;color:var(--text-secondary);">
              🏬 ${escapeHtml(store?.name || s.storeName || '—')} ${dept || s.teamName ? ` · 👥 ${escapeHtml(dept?.name || s.teamName)}` : ''}
            </div>
            ${s.notes ? `<div style="font-size:13px;color:var(--text-muted);margin-top:6px;line-height:1.5;">${escapeHtml(s.notes)}</div>` : ''}
            ${s.file ? `<div style="font-size:13px;margin-top:6px;font-weight:600;">📄 ${s.file.url ? `<a href="${escapeHtml(s.file.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary);">Ouvrir le planning (${formatBytes(s.file.sizeBytes)})</a>` : `Fichier joint (${formatBytes(s.file.sizeBytes)})`}</div>` : ''}
          </div>
          <div style="display:flex;gap:8px;flex-shrink:0;">
            ${!isPub ? `<button class="btn btn-success btn-sm" onclick="publishSchedule('${s.id}')">Publier</button>` : ''}
            <button class="btn btn-ghost btn-sm" onclick="deleteSchedulePrompt('${s.id}')" style="color:var(--danger)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
            </button>
          </div>
        </div>
      </div>`;
    }).join('');
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

// ---------------------------------------------------------------------------
// Modals : Formulaire Shift & Formulaire Document
// ---------------------------------------------------------------------------

async function openShiftForm(shiftId = null, prefillDate = null) {
  openModal('Nouveau créneau / Shift', '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement…</div>');

  try {
    const org = _schedState.org || { stores: [], departments: [] };
    const users = _schedState.users || [];

    const userOpts = users.map(u => {
      const scopeLabel = u.role === 'store_manager' ? (u.departmentId ? 'Manager de rayon' : 'Manager magasin') : 'Salarié';
      return `<option value="${escapeHtml(u.id)}">${escapeHtml(u.firstName || u.first_name)} ${escapeHtml(u.lastName || u.last_name)} · ${escapeHtml(u.employeeNumber || u.employee_number || 'Matricule absent')} · ${scopeLabel}</option>`;
    }).join('');

    const defaultDate = prefillDate || _schedState.weekStart || isoMonday();

    const html = `
      <form id="shift-form">
        <div class="form-group">
          <label class="form-label">Salarié *</label>
          <select class="form-input" id="shift-user-id" required>
            <option value="">— Sélectionner un collaborateur —</option>
            ${userOpts}
          </select>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Date *</label>
            <input type="date" class="form-input" id="shift-date" value="${defaultDate}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Poste / Rôle (optionnel)</label>
            <input type="text" class="form-input" id="shift-role" placeholder="Ex: Caisse, Rayon, Drive" maxlength="100" />
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Heure de début *</label>
            <input type="time" class="form-input" id="shift-start" value="08:00" required />
          </div>
          <div class="form-group">
            <label class="form-label">Heure de fin *</label>
            <input type="time" class="form-input" id="shift-end" value="16:00" required />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Pause non travaillée (minutes)</label>
          <input type="number" class="form-input" id="shift-break" value="30" min="0" max="180" />
        </div>

        <div class="form-group">
          <label class="form-label">Consignes / Notes (optionnel)</label>
          <textarea class="form-input" id="shift-notes" rows="2" placeholder="Ex: Remplacement pause déjeuner de 12h à 12h30"></textarea>
        </div>

        <div id="shift-form-error" class="alert alert-error hidden"></div>

        <div class="modal-footer" style="padding:0;margin-top:12px;">
          <button type="button" class="btn btn-outline" onclick="closeModal()">Annuler</button>
          <button type="submit" class="btn btn-primary" id="shift-form-submit">Enregistrer le shift</button>
        </div>
      </form>
    `;

    openModal(shiftId ? 'Modifier le shift' : 'Ajouter un shift', html);

    el('shift-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hide('shift-form-error');

      const userId = el('shift-user-id').value;
      const date = el('shift-date').value;
      const startTime = el('shift-start').value;
      const endTime = el('shift-end').value;
      const breakMinutes = parseInt(el('shift-break').value, 10) || 0;
      const roleLabel = el('shift-role').value.trim() || undefined;
      const notes = el('shift-notes').value.trim() || undefined;

      if (!userId || !date || !startTime || !endTime) {
        el('shift-form-error').textContent = 'Veuillez remplir tous les champs obligatoires.';
        show('shift-form-error');
        return;
      }

      el('shift-form-submit').disabled = true;

      try {
        await ApiShifts.create({
          userId,
          date,
          startTime,
          endTime,
          breakMinutes,
          roleLabel,
          notes,
        });

        closeModal();
        showToast('Shift planifié avec succès ✓', 'success');
        loadShiftsGrid();
      } catch (err) {
        el('shift-form-error').textContent = err.message;
        show('shift-form-error');
      } finally {
        el('shift-form-submit').disabled = false;
      }
    });
  } catch (err) {
    openModal('Erreur', `<div class="alert alert-error">${escapeHtml(err.message)}</div>`);
  }
}

async function deleteShiftPrompt(id) {
  if (!confirm('Supprimer ce créneau ?')) return;
  try {
    await ApiShifts.delete(id);
    showToast('Créneau supprimé', 'info');
    loadShiftsGrid();
  } catch (err) {
    alert(err.message);
  }
}

async function openScheduleForm() {
  const org = _schedState.org || { stores: [], departments: [] };
  const storeOpts = org.stores.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');

  const html = `
    <form id="sched-form">
      <div class="form-group">
        <label class="form-label">Magasin *</label>
        <select class="form-input" id="sched-store-id" required>
          <option value="">— Sélectionner —</option>
          ${storeOpts}
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="sched-department-id">Équipe / Rayon (optionnel)</label>
        <select class="form-input" id="sched-department-id" disabled>
          <option value="">Tout le magasin</option>
        </select>
        <div class="form-hint">Laissez « Tout le magasin » pour diffuser le planning à tous les salariés du magasin.</div>
      </div>

      <div class="form-group">
        <label class="form-label">Semaine du * (Lundi)</label>
        <input type="date" class="form-input" id="sched-week-start" value="${_schedState.weekStart}" required />
      </div>

      <div class="form-group">
        <label class="form-label">Titre du document</label>
        <input class="form-input" id="sched-title" placeholder="Ex: Planning Équipe Frais Semaine 44" />
      </div>

      <div class="form-group">
        <label class="form-label">Notes d'accompagnement</label>
        <textarea class="form-input" id="sched-notes" rows="3" placeholder="Informations importantes sur les rotations…"></textarea>
      </div>

      <div class="form-group">
        <label class="form-label" for="sched-file">Planning PDF (optionnel, 15 Mo maximum)</label>
        <input class="form-input" id="sched-file" type="file" accept="application/pdf,.pdf" />
        <div class="form-hint">Le fichier sera stocké de façon privée et accessible aux salariés ciblés après publication.</div>
        <div id="sched-file-info" class="form-hint" style="margin-top:6px;"></div>
      </div>

      <div id="sched-form-error" class="alert alert-error hidden"></div>
      <div class="modal-footer" style="padding:0;margin-top:12px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn btn-primary" id="sched-form-submit">Créer le planning</button>
      </div>
    </form>
  `;

  openModal('Nouveau planning hebdomadaire', html);

  function updateScheduleDepartments(storeId) {
    const select = el('sched-department-id');
    const departments = org.departments.filter(d => d.storeId === storeId);
    select.innerHTML = '<option value="">Tout le magasin</option>' + departments.map(d => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join('');
    select.disabled = !storeId || departments.length === 0;
  }
  el('sched-store-id').addEventListener('change', (e) => updateScheduleDepartments(e.target.value));

  el('sched-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    const info = el('sched-file-info');
    if (!file) { info.textContent = ''; return; }
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      e.target.value = '';
      info.textContent = 'Veuillez sélectionner un fichier PDF.';
      info.style.color = 'var(--danger)';
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      e.target.value = '';
      info.textContent = 'Le fichier dépasse la limite de 15 Mo.';
      info.style.color = 'var(--danger)';
      return;
    }
    info.style.color = 'var(--text-muted)';
    info.textContent = `Fichier sélectionné : ${file.name} (${formatBytes(file.size)})`;
  });

  el('sched-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submit = el('sched-form-submit');
    const error = el('sched-form-error');
    hide('sched-form-error');
    const storeId = el('sched-store-id').value;
    const departmentId = el('sched-department-id').value || undefined;
    const weekStart = el('sched-week-start').value;
    const title = el('sched-title').value.trim() || undefined;
    const notes = el('sched-notes').value.trim() || undefined;
    const file = el('sched-file').files?.[0] || null;

    submit.disabled = true;
    try {
      let uploadedFile;
      if (file) {
        submit.textContent = 'Envoi du PDF…';
        const mimeType = 'application/pdf';
        const upload = await ApiMedia.getUploadUrl(mimeType, file.size);
        await ApiMedia.uploadToStorage(upload.uploadUrl, file, null, mimeType);
        uploadedFile = { storagePath: upload.storagePath, mimeType, sizeBytes: file.size };
      }
      submit.textContent = 'Création…';
      await ApiSchedules.create({ storeId, departmentId, weekStart, title, notes, file: uploadedFile });
      closeModal();
      showToast('Planning créé avec succès ✓', 'success');
      loadDocumentsList();
    } catch (err) {
      error.textContent = err.message || 'Impossible de créer le planning.';
      show('sched-form-error');
    }
    submit.disabled = false;
    submit.textContent = 'Créer le planning';
  });
}

async function publishSchedule(id) {
  try {
    await ApiSchedules.update(id, { status: 'published' });
    showToast('Planning publié et notifié aux salariés ✓', 'success');
    loadDocumentsList();
  } catch (err) {
    alert(err.message);
  }
}

async function deleteSchedulePrompt(id) {
  if (!confirm('Supprimer ce planning ?')) return;
  try {
    await ApiSchedules.delete(id);
    showToast('Planning supprimé', 'info');
    loadDocumentsList();
  } catch (err) {
    alert(err.message);
  }
}

// Helpers
function isoMonday() {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d.toISOString().split('T')[0];
}

function weekLabel(isoDate) {
  if (!isoDate) return 'Semaine';
  const start = new Date(isoDate);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return `${start.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
}
