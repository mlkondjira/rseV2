/* ===================================================================
   pages/employees.js — Gestion des employés
   =================================================================== */

let _empState = { page: 1, search: '', role: '', status: '', storeId: '', stores: [], departments: [], limit: 20 };

async function renderEmployees() {
  el('topbar-title').textContent = 'Employés';
  const isHR = Auth.isHrAdmin();
  const isManager = Auth.isManager();

  // Action bar (only HR admin can manage)
  if (isHR) {
    el('topbar-actions').innerHTML = `
      <button class="btn btn-outline btn-sm" id="emp-import-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        Importer CSV
      </button>
      <button class="btn btn-primary btn-sm" id="employees-new-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Nouvel employé
      </button>`;
    setTimeout(() => {
      el('employees-new-btn')?.addEventListener('click', () => openEmployeeForm());
      el('emp-import-btn')?.addEventListener('click', () => openImportModal());
    }, 0);
  } else {
    el('topbar-actions').innerHTML = '';
  }

  // Load org for filters
  try {
    const org = await ApiOrg.get();
    _empState.stores = org.stores;
    _empState.departments = org.departments;
  } catch (_) {}

  const storeOptions = _empState.stores.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');

  // Determine scope label for managers
  let scopeBanner = '';
  if (isManager) {
    const user = Auth.user;
    const myStore = _empState.stores.find(s => s.id === user.storeId);
    const myDept = _empState.departments.find(d => d.id === user.departmentId);
    const scopeText = myDept
      ? `Rayon : ${myDept.name}${myStore ? ` (${myStore.name})` : ''}`
      : myStore
        ? `Magasin : ${myStore.name}`
        : 'Votre périmètre';
    scopeBanner = `
      <div style="background:linear-gradient(135deg,#eef2ff,#e0e7ff);border:1px solid #c7d2fe;border-radius:10px;padding:14px 20px;margin-bottom:16px;display:flex;align-items:center;gap:10px;">
        <span style="font-size:20px;">${myDept ? '👥' : '🏬'}</span>
        <div>
          <div style="font-weight:700;font-size:14px;color:#3730a3;">Collaborateurs de votre périmètre</div>
          <div style="font-size:13px;color:#4338ca;margin-top:2px;">${escapeHtml(scopeText)} — Lecture seule</div>
        </div>
      </div>`;
  }

  el('page-container').innerHTML = `
    ${scopeBanner}
    <!-- Toolbar -->
    <div class="toolbar">
      <div class="search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="emp-search" placeholder="Nom, matricule…" value="${escapeHtml(_empState.search)}" />
      </div>
      <select class="filter-select" id="emp-role-filter">
        <option value="">Tous les rôles</option>
        <option value="hr_admin">Admin RH</option>
        <option value="store_manager">Manager</option>
        <option value="employee">Employé</option>
      </select>
      <select class="filter-select" id="emp-status-filter">
        <option value="">Tous les statuts</option>
        <option value="active">Actif</option>
        <option value="suspended">Suspendu</option>
        <option value="offboarded">Hors effectifs</option>
      </select>
      ${isHR && storeOptions ? `<select class="filter-select" id="emp-store-filter"><option value="">Tous les magasins</option>${storeOptions}</select>` : ''}
    </div>

    <!-- Table card -->
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Employé</th>
              <th>Matricule</th>
              <th>Rôle</th>
              <th>Magasin / Rayon</th>
              ${isHR ? '<th>Téléphone</th>' : ''}
              <th>Statut</th>
              ${isHR ? '<th style="text-align:right">Actions</th>' : ''}
            </tr>
          </thead>
          <tbody id="emp-tbody">${skeletonRows(isHR ? 7 : 5)}</tbody>
        </table>
      </div>
      <div id="emp-pagination"></div>
    </div>
  `;

  // Bind filters
  let searchTimeout;
  el('emp-search').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => { _empState.search = e.target.value; _empState.page = 1; loadEmployees(); }, 350);
  });
  el('emp-role-filter').addEventListener('change', (e) => { _empState.role = e.target.value; _empState.page = 1; loadEmployees(); });
  el('emp-status-filter').addEventListener('change', (e) => { _empState.status = e.target.value; _empState.page = 1; loadEmployees(); });
  el('emp-store-filter')?.addEventListener('change', (e) => { _empState.storeId = e.target.value; _empState.page = 1; loadEmployees(); });

  await loadEmployees();
}

async function loadEmployees() {
  const isHR = Auth.isHrAdmin();
  const colCount = isHR ? 7 : 5;
  el('emp-tbody').innerHTML = skeletonRows(colCount);
  try {
    const data = await ApiUsers.list({
      page: _empState.page,
      limit: _empState.limit,
      search: _empState.search,
      role: _empState.role,
      status: _empState.status,
      storeId: _empState.storeId,
    });

    const users = data.items ?? [];
    const total = data.total ?? users.length;

    if (!users.length) {
      el('emp-tbody').innerHTML = `<tr><td colspan="${colCount}">
        <div class="empty-state">
          <div class="empty-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg></div>
          <div class="empty-title">Aucun employé trouvé</div>
          <div class="empty-desc">${isHR ? 'Modifiez vos filtres ou ajoutez un premier employé' : 'Aucun collaborateur dans votre périmètre'}</div>
        </div></td></tr>`;
      el('emp-pagination').innerHTML = '';
      return;
    }

    el('emp-tbody').innerHTML = users.map(u => {
      const store = _empState.stores.find(s => s.id === u.storeId);
      const dept = _empState.departments.find(d => d.id === u.departmentId);
      return `<tr>
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="user-avatar" style="width:36px;height:36px;font-size:13px;flex-shrink:0;">${escapeHtml(getInitials(u.firstName, u.lastName))}</div>
            <div>
              <div style="font-weight:600;">${escapeHtml(u.firstName)} ${escapeHtml(u.lastName)}</div>
              ${u.jobTitle ? `<div class="td-muted">${escapeHtml(u.jobTitle)}</div>` : ''}
            </div>
          </div>
        </td>
        <td class="td-muted">${escapeHtml(u.employeeNumber)}</td>
        <td><span class="badge ${u.role === 'hr_admin' ? 'badge-purple' : u.role === 'store_manager' ? 'badge-info' : 'badge-neutral'}">${u.role === 'store_manager' ? (u.departmentId ? 'Manager de rayon' : 'Manager magasin') : roleLabel(u.role)}</span></td>
        <td class="td-muted">${store ? escapeHtml(store.name) : '—'}${dept ? ` · ${escapeHtml(dept.name)}` : ''}</td>
        ${isHR ? `<td class="td-muted">${escapeHtml(u.phone || '—')}</td>` : ''}
        <td>${statusBadge(u.status || 'active')}</td>
        ${isHR ? `<td>
          <div class="td-actions">
            <button class="btn btn-ghost btn-sm" data-emp-edit="${u.id}" title="Modifier">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn btn-ghost btn-sm" data-emp-actions="${u.id}" data-emp-status="${u.status || 'active'}" title="Actions">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
            </button>
          </div>
        </td>` : ''}
      </tr>`;
    }).join('');

    // Bind row actions
    el('emp-tbody').querySelectorAll('[data-emp-edit]').forEach(btn => {
      btn.addEventListener('click', () => openEmployeeForm(btn.dataset.empEdit));
    });
    el('emp-tbody').querySelectorAll('[data-emp-actions]').forEach(btn => {
      btn.addEventListener('click', (e) => openEmpActionsMenu(e, btn.dataset.empActions, btn.dataset.empStatus));
    });

    renderPagination('emp-pagination', { page: _empState.page, total, limit: _empState.limit }, (p) => { _empState.page = p; loadEmployees(); });
  } catch (e) {
    el('emp-tbody').innerHTML = `<tr><td colspan="7"><div class="alert alert-error" style="margin:16px;">Erreur : ${escapeHtml(e.message)}</div></td></tr>`;
  }
}

// ---------- Employee Form (create / edit) ----------
async function openEmployeeForm(userId = null) {
  const org = { stores: _empState.stores, departments: _empState.departments };
  let emp = null;

  if (userId) {
    try { emp = await ApiUsers.getOne(userId); } catch (e) { showToast(e.message, 'error'); return; }
  }

  const storeOpts = org.stores.map(s => `<option value="${escapeHtml(s.id)}" ${emp?.storeId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.code)})</option>`).join('');

  const html = `
    <form id="emp-form" novalidate>
      <div class="form-row">
      <div class="form-group"><label class="form-label">Prénom *</label><input class="form-input" id="ef-first" value="${escapeHtml(emp?.firstName || '')}" required /></div>
        <div class="form-group"><label class="form-label">Nom *</label><input class="form-input" id="ef-last" value="${escapeHtml(emp?.lastName || '')}" required /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Matricule *</label><input class="form-input" id="ef-num" value="${escapeHtml(emp?.employeeNumber || '')}" ${userId ? 'readonly style="opacity:.6"' : ''} required /></div>
        <div class="form-group"><label class="form-label">Téléphone</label><input class="form-input" id="ef-phone" value="${escapeHtml(emp?.phone || '')}" placeholder="+221770000000" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Rôle *</label>
          <select class="form-input" id="ef-role">
            <option value="employee" ${emp?.role === 'employee' ? 'selected' : ''}>Employé</option>
            <option value="store_manager" ${emp?.role === 'store_manager' ? 'selected' : ''}>Manager</option>
            ${Auth.isHrAdmin() ? `<option value="hr_admin" ${emp?.role === 'hr_admin' ? 'selected' : ''}>Admin RH</option>` : ''}
          </select>
          <small class="td-muted" id="ef-role-help"></small>
        </div>
        <div class="form-group"><label class="form-label">Poste / Fonction</label><input class="form-input" id="ef-job" value="${escapeHtml(emp?.jobTitle || '')}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Magasin</label>
          <select class="form-input" id="ef-store"><option value="">— Aucun —</option>${storeOpts}</select>
        </div>
        <div class="form-group"><label class="form-label">Rayon / Équipe</label>
          <div style="display:flex;gap:8px;align-items:center;">
            <select class="form-input" id="ef-dept" style="flex:1;"><option value="">— Aucun —</option></select>
            ${Auth.isHrAdmin() ? `<button type="button" class="btn btn-outline btn-sm" id="ef-add-dept-btn" title="Créer un nouveau rayon" style="white-space:nowrap;height:38px;padding:0 10px;font-size:12px;">+ Nouveau rayon</button>` : ''}
          </div>
          <small class="td-muted">Pour un manager : choisissez un rayon pour limiter ses droits à cette équipe. Sans rayon, il gère tout le magasin.</small>
        </div>
      </div>
      <div id="ef-error" class="alert alert-error hidden"></div>
      <div class="modal-footer" style="padding:0;margin-top:8px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn btn-primary" id="ef-submit">
          <span id="ef-submit-text">${userId ? 'Enregistrer' : 'Créer l\'employé'}</span>
          <span id="ef-spinner" class="spinner hidden"></span>
        </button>
      </div>
    </form>`;

  openModal(userId ? 'Modifier l\'employé' : 'Nouvel employé', html);

  // Populate department select based on store
  function updateDepts(storeId) {
    const depts = org.departments.filter(d => d.storeId === storeId);
    el('ef-dept').innerHTML = '<option value="">— Aucun —</option>' + depts.map(d => `<option value="${escapeHtml(d.id)}" ${emp?.departmentId === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('');
    el('ef-dept').disabled = !storeId || depts.length === 0;
  }
  if (emp?.storeId) updateDepts(emp.storeId);
  el('ef-store')?.addEventListener('change', (e) => updateDepts(e.target.value));

  // Quick department creation
  el('ef-add-dept-btn')?.addEventListener('click', async () => {
    const storeId = el('ef-store')?.value;
    if (!storeId) {
      showToast('Veuillez d\'abord choisir un magasin avant de créer un rayon.', 'warning');
      return;
    }
    const name = window.prompt('Nom du nouveau rayon ou de l\'équipe (ex: Poissonnerie, Drive, Boucherie...) :');
    if (!name || !name.trim()) return;
    try {
      const created = await ApiOrg.createDepartment(storeId, name.trim());
      showToast(`Rayon « ${created.name} » ajouté avec succès !`, 'success');
      _empState.departments.push(created);
      org.departments.push(created);
      updateDepts(storeId);
      el('ef-dept').value = created.id;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  function updateRoleScope() {
    const isHrAdmin = el('ef-role').value === 'hr_admin';
    const store = el('ef-store');
    const department = el('ef-dept');
    if (isHrAdmin) {
      store.value = '';
      updateDepts('');
      department.value = '';
    }
    store.disabled = isHrAdmin;
    department.disabled = isHrAdmin || !store.value || !org.departments.some(d => d.storeId === store.value);
    el('ef-role-help').textContent = isHrAdmin
      ? 'L’Admin RH accède à toute l’entreprise ; aucune affectation magasin ou rayon.'
      : 'Pour un manager : choisissez un magasin, puis éventuellement un rayon pour limiter ses droits à cette équipe.';
  }
  el('ef-role')?.addEventListener('change', updateRoleScope);
  updateRoleScope();

  // Submit
  el('emp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hide('ef-error');
    const body = {
      firstName: el('ef-first').value.trim(),
      lastName: el('ef-last').value.trim(),
      ...(!userId ? { employeeNumber: el('ef-num').value.trim() } : {}),
      phone: userId ? (el('ef-phone').value.trim() || null) : (el('ef-phone').value.trim() || undefined),
      role: el('ef-role').value,
      jobTitle: userId ? (el('ef-job').value.trim() || null) : (el('ef-job').value.trim() || undefined),
      storeId: el('ef-store').value || (userId ? null : undefined),
      departmentId: el('ef-dept').value || (userId ? null : undefined),
    };
    if (!body.firstName || !body.lastName || (!userId && !body.employeeNumber)) {
      el('ef-error').textContent = 'Prénom, nom et matricule sont obligatoires.';
      show('ef-error'); return;
    }
    el('ef-submit').disabled = true;
    show('ef-spinner');
    try {
      if (userId) {
        await ApiUsers.update(userId, body);
        showToast('Employé mis à jour', 'success');
      } else {
        const res = await ApiUsers.create(body);
        const pwd = res.temporaryPassword || res.user?.temporaryPassword;
        closeModal();
        if (pwd) {
          openModal('Compte créé ✓', `
            <div class="alert alert-success">L'employé a bien été créé. Transmettez-lui ce mot de passe temporaire.</div>
            <div style="background:var(--bg);border-radius:8px;padding:16px;font-family:monospace;font-size:20px;text-align:center;letter-spacing:4px;font-weight:700;color:var(--text);">${escapeHtml(pwd)}</div>
            <p style="font-size:13px;color:var(--text-muted);margin-top:12px;">Ce mot de passe ne sera plus affiché. L'employé devra le changer à sa première connexion.</p>
            <div class="modal-footer" style="padding:0;margin-top:16px;"><button class="btn btn-primary" onclick="closeModal()">Fermer</button></div>`);
        }
        showToast('Employé créé avec succès', 'success');
      }
      loadEmployees();
    } catch (err) {
      el('ef-error').textContent = err.message;
      show('ef-error');
    } finally {
      el('ef-submit').disabled = false;
      hide('ef-spinner');
    }
  });
}

// ---------- Employee quick actions menu ----------
async function openEmpActionsMenu(event, userId, currentStatus) {
  event.stopPropagation();
  // Remove existing menu
  document.querySelectorAll('.ctx-menu').forEach(m => m.remove());

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.style.cssText = `position:fixed;background:white;border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow);z-index:150;min-width:200px;overflow:hidden;font-size:14px;`;

  const items = [
    currentStatus === 'active' ? { label: '⏸ Suspendre', action: 'suspend' } : { label: '▶ Réactiver', action: 'activate' },
    { label: '🔑 Réinitialiser mot de passe', action: 'reset' },
    { label: '🔓 Déverrouiller le compte', action: 'unlock' },
    { label: '🚪 Mettre hors effectifs', action: 'offboard', danger: true },
  ];

  menu.innerHTML = items.map(i => `
    <button data-action="${i.action}" style="width:100%;text-align:left;padding:12px 16px;border:none;background:none;cursor:pointer;font-size:14px;color:${i.danger ? 'var(--danger)' : 'var(--text)'};transition:background 0.15s;">
      ${i.label}
    </button>`).join('');

  document.body.appendChild(menu);
  const rect = event.target.getBoundingClientRect();
  menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 10)}px`;
  menu.style.right = `${window.innerWidth - rect.right}px`;

  const close = () => menu.remove();
  setTimeout(() => document.addEventListener('click', close, { once: true }), 0);

  menu.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('mouseenter', () => btn.style.background = 'var(--surface-hover)');
    btn.addEventListener('mouseleave', () => btn.style.background = 'none');
    btn.addEventListener('click', async () => {
      close();
      const action = btn.dataset.action;
      try {
        if (action === 'suspend') {
          if (await confirm('Suspendre cet employé ? Il ne pourra plus se connecter.', { danger: true, okLabel: 'Suspendre' })) {
            await ApiUsers.setStatus(userId, 'suspended'); showToast('Compte suspendu', 'warning'); loadEmployees();
          }
        } else if (action === 'activate') {
          await ApiUsers.setStatus(userId, 'active'); showToast('Compte réactivé', 'success'); loadEmployees();
        } else if (action === 'offboard') {
          if (await confirm('Mettre cet employé hors effectifs ? Cette action supprime son accès définitivement.', { danger: true, okLabel: 'Confirmer' })) {
            await ApiUsers.setStatus(userId, 'offboarded'); showToast('Employé mis hors effectifs', 'warning'); loadEmployees();
          }
        } else if (action === 'reset') {
          if (await confirm('Réinitialiser le mot de passe de cet employé ?', { okLabel: 'Réinitialiser' })) {
            const res = await ApiUsers.resetPassword(userId);
            const pwd = res.temporaryPassword;
            openModal('Mot de passe réinitialisé ✓', `
              <div class="alert alert-success">Nouveau mot de passe temporaire :</div>
              <div style="background:var(--bg);border-radius:8px;padding:16px;font-family:monospace;font-size:22px;text-align:center;letter-spacing:4px;font-weight:700;">${escapeHtml(pwd)}</div>
              <div class="modal-footer" style="padding:0;margin-top:16px;"><button class="btn btn-primary" onclick="closeModal()">Fermer</button></div>`);
          }
        } else if (action === 'unlock') {
          await ApiUsers.unlock(userId); showToast('Compte déverrouillé', 'success');
        }
      } catch (e) { showToast(e.message, 'error'); }
    });
  });
}

// ---------- CSV Import ----------
function openImportModal() {
  const csvTemplateUrl = `${new URL(API_BASE).origin}/docs/modele-import-employes.csv`;
  const html = `
    <div id="import-step-1">
      <p style="font-size:14px;color:var(--text-secondary);margin-bottom:16px;">Importez jusqu'à 500 employés en une seule opération. Remplacez les lignes d'exemple par vos données et utilisez le code exact de chaque magasin. <a href="${csvTemplateUrl}" download="modele-import-employes.csv" style="color:var(--primary);font-weight:600;">Télécharger le modèle CSV</a></p>
      <div class="upload-zone" id="import-drop-zone">
        <div class="upload-zone-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></div>
        <div class="upload-zone-title">Glissez votre fichier CSV ici</div>
        <div class="upload-zone-hint">ou <label for="import-file-input" style="color:var(--primary);cursor:pointer;font-weight:600;">choisissez un fichier</label></div>
        <input type="file" id="import-file-input" accept=".csv,.txt" style="display:none" />
      </div>
      <div class="form-group" style="margin-top:16px;">
        <label class="form-label">Indicatif téléphone par défaut</label>
        <input class="form-input" id="import-cc" value="+221" style="max-width:150px;" />
        <div class="form-hint">Ajouté aux numéros sans indicatif dans le fichier</div>
      </div>
      <div id="import-preview" class="hidden" style="margin-top:16px;"></div>
      <div id="import-error" class="alert alert-error hidden" style="margin-top:12px;"></div>
      <div class="modal-footer" style="padding:0;margin-top:16px;">
        <button class="btn btn-outline" onclick="closeModal()">Annuler</button>
        <button class="btn btn-outline" id="import-dry-btn" disabled>Tester (dry run)</button>
        <button class="btn btn-primary" id="import-do-btn" disabled>Importer</button>
      </div>
    </div>`;

  openModal('Importer des employés (CSV)', html, { large: true });

  let csvContent = null;

  function handleFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      csvContent = e.target.result;
      el('import-drop-zone').innerHTML = `<div style="color:var(--success);font-weight:600;">✓ ${escapeHtml(file.name)} (${formatBytes(file.size)})</div>`;
      el('import-dry-btn').disabled = false;
      el('import-do-btn').disabled = false;
    };
    reader.readAsText(file, 'utf-8');
  }

  el('import-file-input').addEventListener('change', (e) => handleFile(e.target.files[0]));
  const zone = el('import-drop-zone');
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('drag-over'); handleFile(e.dataTransfer.files[0]); });

  el('import-dry-btn').addEventListener('click', async () => {
    hide('import-error');
    el('import-dry-btn').disabled = true;
    el('import-dry-btn').textContent = 'Test en cours…';
    try {
      const res = await ApiUsers.importCsvDryRun(csvContent, el('import-cc').value.trim());
      el('import-preview').innerHTML = `
        <div class="alert alert-success">✓ Fichier valide : <strong>${res.total}</strong> employés peuvent être importés.</div>
        <div style="font-size:13px;color:var(--text-muted);">Aperçu des 5 premières lignes :</div>
        <table style="margin-top:8px;width:100%;font-size:13px;"><thead><tr>${['Matricule','Prénom','Nom','Rôle'].map(h => `<th style="padding:6px 8px;text-align:left;color:var(--text-muted)">${h}</th>`).join('')}</tr></thead>
        <tbody>${(res.preview || []).map(r => `<tr>${[r.employeeNumber,r.firstName,r.lastName,roleLabel(r.role)].map(v => `<td style="padding:6px 8px;">${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      show('import-preview');
    } catch (e) {
      el('import-error').innerHTML = `<strong>${escapeHtml(e.message)}</strong>${e.details?.errors ? '<ul style="margin-top:8px;padding-left:20px;">' + e.details.errors.slice(0, 10).map(er => `<li>Ligne ${escapeHtml(er.line)} (${escapeHtml(er.employeeNumber)}) — ${escapeHtml(er.field)} : ${escapeHtml(er.message)}</li>`).join('') + '</ul>' : ''}`;
      show('import-error');
    } finally {
      el('import-dry-btn').textContent = 'Tester (dry run)';
      el('import-dry-btn').disabled = false;
    }
  });

  el('import-do-btn').addEventListener('click', async () => {
    if (!await confirm(`Créer les employés du fichier CSV ? Cette action est irréversible.`, { okLabel: 'Importer', danger: false })) return;
    el('import-do-btn').disabled = true;
    el('import-do-btn').textContent = 'Import en cours…';
    hide('import-error');
    try {
      const res = await ApiUsers.importCsv(csvContent, el('import-cc').value.trim());
      closeModal();
      showToast(`${res.created} employés importés avec succès`, 'success');
      openModal('Import terminé ✓', `
        <div class="alert alert-success"><strong>${res.created}</strong> employés ont été créés avec des mots de passe temporaires.</div>
        <p style="font-size:14px;color:var(--text-secondary);margin-bottom:16px;">Téléchargez la liste des mots de passe temporaires à distribuer :</p>
        <button class="btn btn-primary" id="dl-creds">⬇ Télécharger les identifiants (CSV)</button>
        <div class="modal-footer" style="padding:0;margin-top:16px;"><button class="btn btn-outline" onclick="closeModal()">Fermer</button></div>`);
      el('dl-creds')?.addEventListener('click', () => {
        const csvCell = (val) => {
          const s = String(val ?? '');
          const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
          return `"${safe.replace(/"/g, '""')}"`;
        };
        const csvOut = 'Matricule,Prénom,Nom,Mot de passe temporaire\n' + res.credentials.map(c => [c.employeeNumber, c.firstName, c.lastName, c.temporaryPassword].map(csvCell).join(',')).join('\n');
        const blob = new Blob([csvOut], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'identifiants-temporaires.csv'; a.click();
      });
      loadEmployees();
    } catch (e) {
      el('import-error').innerHTML = `<strong>${escapeHtml(e.message)}</strong>${e.details?.errors ? '<ul style="margin-top:8px;padding-left:20px;">' + e.details.errors.slice(0, 10).map(er => `<li>Ligne ${escapeHtml(er.line)} — ${escapeHtml(er.field)} : ${escapeHtml(er.message)}</li>`).join('') + '</ul>' : ''}`;
      show('import-error');
      el('import-do-btn').disabled = false;
      el('import-do-btn').textContent = 'Importer';
    }
  });
}
