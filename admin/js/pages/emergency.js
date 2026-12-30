/* ===================================================================
   pages/emergency.js — Annuaire d'Urgence & Référents SST (Phase 4)
   =================================================================== */

let _emergState = {
  storeId: '',
  category: '',
  org: null,
  users: [],
};

const CATEGORY_META = {
  sst: { label: 'Secouriste SST', icon: '⛑️', color: '#16a34a', bg: '#dcfce7' },
  security: { label: 'Sécurité & Alarme', icon: '🚨', color: '#dc2626', bg: '#fee2e2' },
  management: { label: 'Astreinte Direction', icon: '👔', color: '#175cd3', bg: '#eff8ff' },
  medical: { label: 'Secours & Santé', icon: '🏥', color: '#0284c7', bg: '#e0f2fe' },
  maintenance: { label: 'Maintenance critique', icon: '🛠️', color: '#d97706', bg: '#fef3c7' },
};

async function renderEmergency() {
  el('topbar-title').textContent = 'Urgences & Sécurité terrain';
  el('topbar-actions').innerHTML = `
    <button class="btn btn-primary btn-sm" id="emerg-new-btn">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      Nouveau contact
    </button>`;

  try {
    const [org, usersRes] = await Promise.all([
      ApiOrg.get(),
      ApiUsers.directory({ limit: 100 }),
    ]);
    _emergState.org = org;
    _emergState.users = usersRes.items ?? [];
  } catch (_) {}

  const org = _emergState.org || { stores: [] };
  const storeOpts = org.stores.map(s => `<option value="${s.id}" ${_emergState.storeId === s.id ? 'selected':''}>${escapeHtml(s.name)}</option>`).join('');

  el('page-container').innerHTML = `
    <div class="toolbar" style="margin-bottom:20px;">
      <select class="filter-select" id="emerg-store-filter">
        <option value="">Tous les périmètres (National & Magasins)</option>
        ${storeOpts}
      </select>
      <select class="filter-select" id="emerg-cat-filter">
        <option value="">Toutes les catégories</option>
        <option value="sst">⛑️ Sauveteurs Secouristes (SST)</option>
        <option value="security">🚨 Sécurité & Évacuation</option>
        <option value="management">👔 Astreinte Direction</option>
        <option value="medical">🏥 Secours Médicaux</option>
        <option value="maintenance">🛠️ Maintenance & Froid</option>
      </select>
    </div>

    <div id="emerg-grid" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(320px, 1fr));gap:14px;"></div>
  `;

  el('emerg-new-btn').addEventListener('click', () => openEmergencyForm());
  el('emerg-store-filter').addEventListener('change', (e) => {
    _emergState.storeId = e.target.value;
    loadEmergencyContacts();
  });
  el('emerg-cat-filter').addEventListener('change', (e) => {
    _emergState.category = e.target.value;
    loadEmergencyContacts();
  });

  await loadEmergencyContacts();
}

async function loadEmergencyContacts() {
  const container = el('emerg-grid');
  container.innerHTML = Array(4).fill(`<div class="card" style="padding:20px;animation:shimmer 1.5s infinite;"><div style="height:18px;background:#f1f5f9;border-radius:4px;width:60%;margin-bottom:8px;"></div><div style="height:14px;background:#f1f5f9;border-radius:4px;width:40%;"></div></div>`).join('');

  try {
    const contacts = await ApiEmergency.list({
      storeId: _emergState.storeId || undefined,
      category: _emergState.category || undefined,
    });

    if (!contacts.length) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column:1 / -1;">
          <div class="empty-icon">🚨</div>
          <div class="empty-title">Aucun contact d'urgence configuré</div>
          <div class="empty-desc">Ajoutez les numéros d’urgence vérifiés pour le pays de l’entreprise et les référents de vos magasins.</div>
          <div style="display:flex;gap:10px;margin-top:14px;">
            <button class="btn btn-primary" onclick="openEmergencyForm()">+ Ajouter un référent</button>
          </div>
        </div>`;
      return;
    }

    container.innerHTML = contacts.map(c => {
      const meta = CATEGORY_META[c.category] || { label: c.category, icon: '📞', color: '#64748b', bg: '#f1f5f9' };

      return `
        <div class="card" style="padding:16px 18px;position:relative;border-left:4px solid ${meta.color};">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
            <span class="badge" style="background:${meta.bg};color:${meta.color};font-weight:700;font-size:11px;">
              ${meta.icon} ${escapeHtml(meta.label)}
            </span>
            ${c.isDuty ? '<span class="badge badge-warning" style="font-weight:800;font-size:11px;">● ASTREINTE EN COURS</span>' : ''}
          </div>

          <div style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:2px;">
            ${escapeHtml(c.title)}
          </div>

          ${c.contactName ? `
            <div style="font-size:13px;color:var(--text-secondary);font-weight:600;margin-bottom:6px;">
              👤 ${escapeHtml(c.contactName)}
            </div>
          ` : ''}

          <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px;padding:8px 12px;background:#f8fafc;border-radius:8px;">
            <a href="tel:${escapeHtml(c.phone)}" style="font-size:16px;font-weight:800;color:var(--primary);text-decoration:none;">
              📞 ${escapeHtml(c.phone)}
            </a>
            <span style="font-size:11px;color:var(--text-muted);font-weight:600;">
              ${c.storeName ? `🏬 ${escapeHtml(c.storeName)}` : '🏢 Tous magasins'}
            </span>
          </div>

          ${c.notes ? `<div style="font-size:12px;color:var(--text-muted);margin-top:8px;line-height:1.4;">${escapeHtml(c.notes)}</div>` : ''}

          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9;">
            <button class="btn btn-ghost btn-sm" style="font-size:12px;" onclick="openEmergencyForm('${c.id}')">Modifier</button>
            <button class="btn btn-ghost btn-sm" style="font-size:12px;color:var(--danger);" onclick="deleteEmergencyContact('${c.id}')">Supprimer</button>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error" style="grid-column:1 / -1;">${escapeHtml(err.message)}</div>`;
  }
}

async function openEmergencyForm(contactId = null) {
  openModal(contactId ? 'Modifier le contact d\'urgence' : 'Nouveau contact d\'urgence', '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement…</div>');

  try {
    const org = _emergState.org || { stores: [] };
    const users = _emergState.users || [];

    let contact = null;
    if (contactId) {
      const all = await ApiEmergency.list({});
      contact = all.find(c => c.id === contactId);
    }

    const storeOpts = org.stores.map(s => `
      <option value="${s.id}" ${(contact?.storeId || _emergState.storeId) === s.id ? 'selected':''}>${escapeHtml(s.name)}</option>
    `).join('');

    const userOpts = users.map(u => `
      <option value="${u.id}" ${contact?.userId === u.id ? 'selected':''}>${escapeHtml(u.firstName || u.first_name)} ${escapeHtml(u.lastName || u.last_name)}</option>
    `).join('');

    const html = `
      <form id="emerg-form">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Catégorie *</label>
            <select class="form-input" id="emerg-cat" required>
              <option value="sst" ${contact?.category === 'sst' ? 'selected':''}>⛑️ Sauveteur Secouriste (SST)</option>
              <option value="security" ${contact?.category === 'security' ? 'selected':''}>🚨 Sécurité & Évacuation</option>
              <option value="management" ${contact?.category === 'management' ? 'selected':''}>👔 Astreinte Direction</option>
              <option value="medical" ${contact?.category === 'medical' ? 'selected':''}>🏥 Secours & Santé</option>
              <option value="maintenance" ${contact?.category === 'maintenance' ? 'selected':''}>🛠️ Maintenance critique</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Périmètre</label>
            <select class="form-input" id="emerg-store">
              <option value="">🏢 National / Tous magasins</option>
              ${storeOpts}
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Intitulé / Rôle *</label>
          <input class="form-input" id="emerg-title" placeholder="Ex: Sauveteur SST Rayon Frais, Astreinte Magasin..." value="${escapeHtml(contact?.title || '')}" required maxlength="100" />
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Nom du contact / organisme</label>
            <input class="form-input" id="emerg-name" placeholder="Ex: Jean Dupont, Société Protect..." value="${escapeHtml(contact?.contactName || '')}" maxlength="100" />
          </div>
          <div class="form-group">
            <label class="form-label">Numéro de téléphone *</label>
            <input class="form-input" id="emerg-phone" type="tel" placeholder="Ex: 06 12 34 56 78 ou 15" value="${escapeHtml(contact?.phone || '')}" required maxlength="30" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Lier à un compte salarié (optionnel)</label>
          <select class="form-input" id="emerg-user">
            <option value="">— Aucun compte associé —</option>
            ${userOpts}
          </select>
        </div>

        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;font-weight:700;color:#b45309;cursor:pointer;">
            <input type="checkbox" id="emerg-duty" style="width:16px;height:16px;accent-color:#d97706;" ${contact?.isDuty ? 'checked':''} />
            ⭐ Référent d'astreinte actif (prioritaire en tête de liste)
          </label>
        </div>

        <div class="form-group">
          <label class="form-label">Consignes complémentaires (optionnel)</label>
          <textarea class="form-input" id="emerg-notes" rows="2" placeholder="Ex: Présent au poste de secours bât. B, joignable de 6h à 21h">${escapeHtml(contact?.notes || '')}</textarea>
        </div>

        <div id="emerg-form-error" class="alert alert-error hidden"></div>

        <div class="modal-footer" style="padding:0;margin-top:14px;">
          <button type="button" class="btn btn-outline" onclick="closeModal()">Annuler</button>
          <button type="submit" class="btn btn-primary" id="emerg-submit">Enregistrer</button>
        </div>
      </form>
    `;

    openModal(contactId ? 'Modifier le contact d\'urgence' : 'Nouveau contact d\'urgence', html);

    el('emerg-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hide('emerg-form-error');

      const category = el('emerg-cat').value;
      const storeId = el('emerg-store').value || null;
      const title = el('emerg-title').value.trim();
      const contactName = el('emerg-name').value.trim() || undefined;
      const phone = el('emerg-phone').value.trim();
      const userId = el('emerg-user').value || null;
      const isDuty = el('emerg-duty').checked;
      const notes = el('emerg-notes').value.trim() || undefined;

      if (!title || !phone) {
        el('emerg-form-error').textContent = 'L\'intitulé et le téléphone sont obligatoires.';
        show('emerg-form-error');
        return;
      }

      el('emerg-submit').disabled = true;

      try {
        if (contactId) {
          await ApiEmergency.update(contactId, {
            category,
            storeId,
            title,
            contactName,
            phone,
            userId,
            isDuty,
            notes,
          });
          showToast('Contact d\'urgence mis à jour ✓', 'success');
        } else {
          await ApiEmergency.create({
            category,
            storeId,
            title,
            contactName,
            phone,
            userId,
            isDuty,
            notes,
          });
          showToast('Contact d\'urgence créé ✓', 'success');
        }

        closeModal();
        loadEmergencyContacts();
      } catch (err) {
        el('emerg-form-error').textContent = err.message;
        show('emerg-form-error');
      } finally {
        el('emerg-submit').disabled = false;
      }
    });
  } catch (err) {
    openModal('Erreur', `<div class="alert alert-error">${escapeHtml(err.message)}</div>`);
  }
}

async function deleteEmergencyContact(id) {
  if (!confirm('Supprimer ce contact d\'urgence ?')) return;
  try {
    await ApiEmergency.delete(id);
    showToast('Contact supprimé', 'info');
    loadEmergencyContacts();
  } catch (err) {
    alert(err.message);
  }
}
