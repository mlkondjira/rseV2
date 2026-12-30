/* ===================================================================
   pages/posts.js — Publications
   =================================================================== */

let _postsState = { page: 1, scope: '', search: '', limit: 15, org: null, cursors: [null], nextCursor: null };

async function renderPosts() {
  el('topbar-title').textContent = 'Publications';
  el('topbar-actions').innerHTML = `
    <button class="btn btn-primary btn-sm" id="posts-new-btn">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      Nouvelle publication
    </button>`;

  // Load org for publish form
  try { _postsState.org = await ApiOrg.get(); } catch (_) {}

  el('page-container').innerHTML = `
    <div class="toolbar">
      <div class="search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="posts-search" placeholder="Rechercher une publication…" />
      </div>
      <select class="filter-select" id="posts-scope-filter">
        <option value="">Tous les niveaux</option>
        <option value="company">🏢 Entreprise</option>
        <option value="store">🏬 Magasin</option>
        <option value="team">👥 Équipe</option>
      </select>
    </div>
    <div id="posts-grid" style="display:flex;flex-direction:column;gap:12px;">
      ${Array(5).fill(`<div class="card" style="padding:20px;"><div style="height:16px;background:#f1f5f9;border-radius:4px;width:60%;margin-bottom:10px;animation:shimmer 1.5s infinite"></div><div style="height:12px;background:#f1f5f9;border-radius:4px;width:90%;animation:shimmer 1.5s infinite"></div></div>`).join('')}
    </div>
    <div id="posts-pagination"></div>
  `;

  el('posts-new-btn').addEventListener('click', () => openPostForm());
  el('posts-scope-filter').addEventListener('change', (e) => { _postsState.scope = e.target.value; resetPostsCursor(); loadPosts(); });

  let st;
  el('posts-search').addEventListener('input', (e) => { clearTimeout(st); st = setTimeout(() => { _postsState.search = e.target.value.trim(); resetPostsCursor(); loadPosts(); }, 400); });

  await loadPosts();
}

function resetPostsCursor() {
  _postsState.page = 1;
  _postsState.cursors = [null];
  _postsState.nextCursor = null;
}

async function loadPosts() {
  el('posts-grid').innerHTML = Array(5).fill(`<div class="card" style="padding:20px;animation:shimmer 1.5s infinite;"><div style="height:16px;background:#f1f5f9;border-radius:4px;width:60%;margin-bottom:10px;"></div><div style="height:12px;background:#f1f5f9;border-radius:4px;width:85%;"></div></div>`).join('');

  try {
    const data = await ApiPosts.feed({
      cursor: _postsState.cursors[_postsState.page - 1] || undefined,
      limit: _postsState.limit,
      scope: _postsState.scope,
      q: _postsState.search || undefined,
    });
    const posts = [...(data.pinned ?? []), ...(data.items ?? [])];
    _postsState.nextCursor = data.nextCursor;

    if (!posts.length) {
      el('posts-grid').innerHTML = `<div class="empty-state">
        <div class="empty-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
        <div class="empty-title">Aucune publication</div>
        <div class="empty-desc">Créez votre première publication pour informer vos équipes</div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="openPostForm()">+ Nouvelle publication</button>
      </div>`;
      el('posts-pagination').innerHTML = '';
      return;
    }

    el('posts-grid').innerHTML = posts.map(post => `
      <div class="card" style="transition:box-shadow 0.18s;">
        <div style="padding:20px 24px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px;">
            <div style="flex:1;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                ${post.is_urgent || post.isUrgent ? '<span class="badge badge-danger">🔴 Urgent</span>' : ''}
                ${post.is_pinned || post.isPinned ? '<span class="badge badge-warning">📌 Épinglé</span>' : ''}
                ${post.requires_acknowledgement || post.requiresAcknowledgement ? '<span class="badge" style="background:var(--primary-light);color:var(--primary-dark);border:1px solid rgba(23,92,211,0.24);font-weight:700;">🛡️ Consigne obligatoire</span>' : ''}
                ${post.poll ? '<span class="badge" style="background:rgba(2,132,199,0.12);color:#0369a1;border:1px solid rgba(2,132,199,0.25);font-weight:700;">📊 Sondage</span>' : ''}
                <span class="badge badge-neutral">${escapeHtml(scopeLabel(post.scope))}</span>
              </div>
              <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">${escapeHtml(post.title || '(Sans titre)')}</div>
              <div style="font-size:14px;color:var(--text-secondary);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(post.body)}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
              ${post.poll ? `
                <button class="btn btn-secondary btn-sm" onclick="openPostPollResults('${post.id}')" title="Résultats du sondage éclair">
                  📊 Sondage (${post.poll.totalVotes ?? 0})
                </button>
              ` : ''}
              ${(post.requires_acknowledgement || post.requiresAcknowledgement) ? `
                <button class="btn btn-secondary btn-sm" onclick="openPostAcknowledgements('${post.id}')" title="Suivi des signatures obligatoires">
                  📋 Signatures (${post.acknowledgementsCount ?? 0})
                </button>
              ` : ''}
              <button class="btn btn-ghost btn-sm" onclick="openPostStats('${post.id}')" title="Statistiques de vues">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              </button>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:16px;font-size:13px;color:var(--text-muted);">
            <span>${escapeHtml(post.author?.name || '—')}</span>
            <span>·</span>
            <span>${formatRelative(post.published_at || post.publishedAt)}</span>
            ${(post.media || post.media?.length) ? `<span>· 📎 ${(post.media || []).length} pièce(s)</span>` : ''}
          </div>
        </div>
      </div>`).join('');

    renderCursorPagination('posts-pagination', {
      page: _postsState.page,
      hasPrevious: _postsState.page > 1,
      hasNext: !!_postsState.nextCursor,
    }, (direction) => {
      if (direction === 'previous') {
        _postsState.page--;
      } else if (_postsState.nextCursor) {
        _postsState.cursors[_postsState.page] = _postsState.nextCursor;
        _postsState.page++;
      }
      loadPosts();
    });
  } catch (e) {
    el('posts-grid').innerHTML = `<div class="alert alert-error">Erreur : ${escapeHtml(e.message)}</div>`;
  }
}

async function openPostStats(postId) {
  openModal('Statistiques de lecture', '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement…</div>');
  try {
    const stats = await ApiPosts.getStats(postId);
    el('modal-body').innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;">
      <div style="text-align:center;padding:20px;background:var(--bg);border-radius:10px;">
          <div style="font-size:28px;font-weight:800;color:var(--primary);">${stats.viewedCount ?? 0} / ${stats.audienceCount ?? 0}</div>
          <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">Salariés ayant vu</div>
        </div>
        <div style="text-align:center;padding:20px;background:var(--bg);border-radius:10px;">
          <div style="font-size:28px;font-weight:800;color:var(--success);">${stats.readPercent ?? 0}%</div>
          <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">Taux de lecture</div>
        </div>
      </div>
      <div class="modal-footer" style="padding:0;"><button class="btn btn-outline" onclick="closeModal()">Fermer</button></div>`;
  } catch (e) {
    el('modal-body').innerHTML = `<div class="alert alert-error">${escapeHtml(e.message)}</div>`;
  }
}

async function openPostForm() {
  const org = _postsState.org || { stores: [], departments: [] };

  const storeOpts = org.stores.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');

  const html = `
    <form id="post-form" novalidate>
      <div class="form-group">
        <label class="form-label">Niveau de diffusion *</label>
        <div class="scope-pills" id="scope-pills">
          <button type="button" class="scope-pill selected" data-scope="company">🏢 Toute l'entreprise</button>
          ${Auth.isHrAdmin() ? `<button type="button" class="scope-pill" data-scope="store">🏬 Un magasin</button>` : ''}
          <button type="button" class="scope-pill" data-scope="team">👥 Une équipe</button>
        </div>
        <input type="hidden" id="post-scope" value="company" />
      </div>

      <div id="post-store-row" class="form-group hidden">
        <label class="form-label">Magasin ciblé</label>
        <select class="form-input" id="post-store-id"><option value="">— Sélectionner —</option>${storeOpts}</select>
      </div>
      <div id="post-dept-row" class="form-group hidden">
        <label class="form-label">Équipe / Rayon</label>
        <select class="form-input" id="post-dept-id"><option value="">— Sélectionner —</option></select>
      </div>

      <div class="form-group">
        <label class="form-label">Titre (optionnel)</label>
        <input class="form-input" id="post-title" placeholder="Ex : Changement d'horaires ce week-end" maxlength="150" />
      </div>
      <div class="form-group">
        <label class="form-label">Contenu *</label>
        <textarea class="form-input" id="post-body" placeholder="Rédigez votre message…" rows="5" maxlength="3000" required></textarea>
      </div>

      <div class="form-row">
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;">
          <label style="font-size:14px;font-weight:600;color:var(--text-secondary);display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="post-urgent" style="width:16px;height:16px;accent-color:var(--danger);" />
            🔴 Publication urgente
          </label>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;">
          <label style="font-size:14px;font-weight:600;color:var(--text-secondary);display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="post-pinned" style="width:16px;height:16px;accent-color:var(--warning);" />
            📌 Épingler en haut du fil
          </label>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;grid-column:1 / -1;">
          <label style="font-size:14px;font-weight:700;color:var(--primary-dark);display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="post-ack-required" style="width:16px;height:16px;accent-color:var(--primary);" />
            🛡️ Consigne obligatoire (exiger un accusé formel « Lu et approuvé »)
          </label>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;grid-column:1 / -1;">
          <label style="font-size:14px;font-weight:700;color:#0284c7;display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="post-poll-enabled" style="width:16px;height:16px;accent-color:#0284c7;" />
            📊 Joindre un sondage éclair (Micro-Poll terrain)
          </label>
        </div>
      </div>

      <!-- Bloc Sondage Éclair -->
      <div id="post-poll-fields" class="hidden" style="background:#f8fafc;padding:16px;border-radius:12px;border:1px solid #e2e8f0;margin-top:10px;">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label" style="font-size:13px;font-weight:700;color:var(--text);">Question du sondage *</label>
          <input class="form-input" id="post-poll-question" placeholder="Ex : Êtes-vous disponible pour l'inventaire samedi ?" maxlength="250" />
        </div>
        <div class="form-group" style="margin-bottom:6px;">
          <label class="form-label" style="font-size:13px;font-weight:700;color:var(--text);">Options de vote (2 à 6 choix)</label>
          <div id="poll-options-list" style="display:flex;flex-direction:column;gap:8px;">
            <input class="form-input poll-opt-input" placeholder="Option 1 (ex: Disponible matin)" maxlength="120" />
            <input class="form-input poll-opt-input" placeholder="Option 2 (ex: Disponible après-midi)" maxlength="120" />
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="poll-add-opt-btn" style="margin-top:8px;color:#0284c7;font-weight:600;">
            + Ajouter une option
          </button>
        </div>
      </div>

      <div id="post-error" class="alert alert-error hidden"></div>
      <div class="modal-footer" style="padding:0;margin-top:8px;">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn btn-primary" id="post-submit">
          <span id="post-submit-text">Publier</span>
          <span id="post-spinner" class="spinner hidden"></span>
        </button>
      </div>
    </form>`;

  openModal('Nouvelle publication', html, { large: true });

  // Toggle sondage
  el('post-poll-enabled').addEventListener('change', (e) => {
    e.target.checked ? show('post-poll-fields') : hide('post-poll-fields');
  });

  el('poll-add-opt-btn').addEventListener('click', () => {
    const list = el('poll-options-list');
    const count = list.querySelectorAll('.poll-opt-input').length;
    if (count >= 6) {
      showToast('Maximum 6 options autorisées.', 'warning');
      return;
    }
    const input = document.createElement('input');
    input.className = 'form-input poll-opt-input';
    input.placeholder = `Option ${count + 1}`;
    input.maxLength = 120;
    list.appendChild(input);
  });

  // Scope pills
  el('scope-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-scope]');
    if (!pill) return;
    el('scope-pills').querySelectorAll('.scope-pill').forEach(p => p.classList.remove('selected'));
    pill.classList.add('selected');
    const scope = pill.dataset.scope;
    el('post-scope').value = scope;
    scope !== 'company' ? show('post-store-row') : hide('post-store-row');
    scope === 'team' ? show('post-dept-row') : hide('post-dept-row');
    if (scope !== 'company') updatePostDepts(el('post-store-id').value);
  });

  function updatePostDepts(storeId) {
    const depts = org.departments.filter(d => d.storeId === storeId);
    el('post-dept-id').innerHTML = '<option value="">— Sélectionner —</option>' + depts.map(d => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join('');
  }
  el('post-store-id')?.addEventListener('change', (e) => updatePostDepts(e.target.value));

  // Submit
  el('post-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hide('post-error');
    const scope = el('post-scope').value;
    const storeId = el('post-store-id')?.value || undefined;
    const deptId = el('post-dept-id')?.value || undefined;
    const body = el('post-body').value.trim();
    if (!body) { el('post-error').textContent = 'Le contenu est obligatoire.'; show('post-error'); return; }
    if (scope !== 'company' && !storeId) { el('post-error').textContent = 'Sélectionnez un magasin.'; show('post-error'); return; }
    if (scope === 'team' && !deptId) { el('post-error').textContent = 'Sélectionnez une équipe.'; show('post-error'); return; }

    let pollPayload = undefined;
    if (el('post-poll-enabled').checked) {
      const q = el('post-poll-question').value.trim();
      if (!q || q.length < 3) {
        el('post-error').textContent = 'La question du sondage doit comporter au moins 3 caractères.';
        show('post-error');
        return;
      }
      const opts = Array.from(el('poll-options-list').querySelectorAll('.poll-opt-input'))
        .map(i => i.value.trim())
        .filter(Boolean);
      if (opts.length < 2) {
        el('post-error').textContent = 'Le sondage requiert au moins 2 options valides.';
        show('post-error');
        return;
      }
      pollPayload = { question: q, options: opts };
    }

    el('post-submit').disabled = true; show('post-spinner');
    try {
      await ApiPosts.create({
        scope,
        storeId: scope !== 'company' ? storeId : undefined,
        departmentId: scope === 'team' ? deptId : undefined,
        title: el('post-title').value.trim() || undefined,
        body,
        isUrgent: el('post-urgent').checked,
        isPinned: el('post-pinned').checked,
        requiresAcknowledgement: el('post-ack-required').checked,
        poll: pollPayload,
      });
      closeModal();
      showToast('Publication envoyée ✓', 'success');
      _postsState.page = 1;
      loadPosts();
    } catch (err) {
      el('post-error').textContent = err.message;
      show('post-error');
    } finally {
      el('post-submit').disabled = false; hide('post-spinner');
    }
  });
}

async function openPostAcknowledgements(postId) {
  openModal('Suivi des signatures obligatoires', '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement du taux de conformité…</div>', { large: true });
  try {
    const data = await ApiPosts.getAcknowledgements(postId);

    const complianceColor = data.complianceRate >= 80 ? '#10b981' : data.complianceRate >= 50 ? '#f59e0b' : '#ef4444';

    const html = `
      <div style="display:flex;flex-direction:column;gap:18px;">
        <div style="background:#f8fafc;border-radius:12px;padding:16px;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Consigne : ${escapeHtml(data.postTitle || 'Note de service')}</div>
            <div style="font-size:24px;font-weight:800;color:var(--text);margin-top:2px;">
              ${data.complianceRate}% <span style="font-size:14px;font-weight:500;color:var(--text-muted);">de conformité légale</span>
            </div>
            <div style="font-size:13px;color:var(--text-muted);margin-top:2px;">
              ${data.signedCount} signés sur ${data.totalAudience} salariés ciblés
            </div>
          </div>
          <div style="width:140px;height:12px;background:#e2e8f0;border-radius:6px;overflow:hidden;">
            <div style="width:${data.complianceRate}%;height:100%;background:${complianceColor};border-radius:6px;transition:width 0.4s;"></div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
          <!-- Signés -->
          <div class="card" style="margin:0;">
            <div class="card-header" style="padding:12px 16px;background:rgba(16,185,129,0.06);">
              <span class="card-title" style="color:#047857;font-size:14px;">✓ Validé & Signé (${data.signedCount})</span>
            </div>
            <div style="max-height:260px;overflow-y:auto;padding:8px;">
              ${data.signed.length === 0 ? '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Aucune signature pour le moment</div>' : data.signed.map(u => `
                <div style="display:flex;align-items:center;justify-content:space-between;padding:8px;border-bottom:1px solid #f1f5f9;font-size:13px;">
                  <div>
                    <div style="font-weight:600;">${escapeHtml(u.firstName)} ${escapeHtml(u.lastName)}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(u.employeeNumber)} · ${escapeHtml(u.deptName || u.storeName || '')}</div>
                  </div>
                  <div style="font-size:11px;color:#10b981;font-weight:600;">
                    ${new Date(u.acknowledgedAt).toLocaleDateString('fr-FR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- En attente -->
          <div class="card" style="margin:0;">
            <div class="card-header" style="padding:12px 16px;background:rgba(239,68,68,0.06);display:flex;justify-content:space-between;align-items:center;">
              <span class="card-title" style="color:#b91c1c;font-size:14px;">⚠️ En attente (${data.pendingCount})</span>
              ${data.pendingCount > 0 ? `<button class="btn btn-ghost btn-sm" id="copy-pending-list-btn" style="font-size:11px;padding:3px 8px;">Copier la liste</button>` : ''}
            </div>
            <div style="max-height:260px;overflow-y:auto;padding:8px;">
              ${data.pending.length === 0 ? '<div style="padding:20px;text-align:center;color:#10b981;font-size:13px;font-weight:600;">🎉 100% de signatures reçues !</div>' : data.pending.map(u => `
                <div style="display:flex;align-items:center;justify-content:space-between;padding:8px;border-bottom:1px solid #f1f5f9;font-size:13px;">
                  <div>
                    <div style="font-weight:600;color:var(--text);">${escapeHtml(u.firstName)} ${escapeHtml(u.lastName)}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(u.employeeNumber)} · ${escapeHtml(u.deptName || u.storeName || '')}</div>
                  </div>
                  <div style="font-size:12px;color:var(--text-muted);">
                    ${escapeHtml(u.phone || 'Non renseigné')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    openModal('Suivi des signatures obligatoires', html, { large: true });
    const copyButton = el('copy-pending-list-btn');
    if (copyButton) {
      copyButton.addEventListener('click', () => copyPendingList(
        data.pending.map((p) => `${p.firstName} ${p.lastName} (${p.phone || p.employeeNumber})`).join('\n'),
      ));
    }
  } catch (err) {
    openModal('Erreur', `<div class="alert alert-error">${escapeHtml(err.message)}</div>`);
  }
}

function copyPendingList(text) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text);
    showToast('Liste des relances copiée dans le presse-papier !', 'success');
  }
}

async function openPostPollResults(postId) {
  openModal('Résultats du sondage éclair', '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement des résultats…</div>', { large: true });
  try {
    const data = await ApiPosts.getPollResults(postId);

    const html = `
      <div style="display:flex;flex-direction:column;gap:18px;">
        <div style="background:#f0f9ff;border-radius:12px;padding:16px;border:1px solid #bae6fd;">
          <div style="font-size:12px;font-weight:700;color:#0284c7;text-transform:uppercase;letter-spacing:0.5px;">Sondage de terrain</div>
          <div style="font-size:20px;font-weight:800;color:#0f172a;margin-top:4px;">${escapeHtml(data.question)}</div>
          <div style="font-size:13px;color:var(--text-muted);margin-top:4px;">
            ${data.totalVotes} vote${data.totalVotes > 1 ? 's' : ''} au total ${data.isExpired ? '· <span style="color:#ef4444;font-weight:700;">Terminé</span>' : '· <span style="color:#10b981;font-weight:700;">En cours</span>'}
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:12px;">
          ${data.options.map((opt) => `
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;position:relative;overflow:hidden;">
              <div style="position:absolute;top:0;bottom:0;left:0;width:${opt.percentage}%;background:rgba(2,132,199,0.08);border-radius:8px;transition:width 0.3s;"></div>
              <div style="position:relative;z-index:1;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <span style="font-size:15px;font-weight:700;color:var(--text);">${escapeHtml(opt.label)}</span>
                  <span style="font-size:16px;font-weight:800;color:#0284c7;">${opt.percentage}% <span style="font-size:13px;font-weight:500;color:var(--text-muted);">(${opt.voteCount} vote${opt.voteCount > 1 ? 's' : ''})</span></span>
                </div>
                ${opt.voters && opt.voters.length > 0 ? `
                  <div style="margin-top:8px;padding-top:8px;border-top:1px dashed #e2e8f0;font-size:12px;color:var(--text-muted);">
                    👥 <strong>Votants :</strong> ${opt.voters.map(v => escapeHtml(v.name)).join(', ')}
                  </div>
                ` : ''}
              </div>
            </div>
          `).join('')}
        </div>

        <div class="modal-footer" style="padding:0;margin-top:10px;">
          <button class="btn btn-outline" onclick="closeModal()">Fermer</button>
        </div>
      </div>
    `;

    openModal('Résultats du sondage éclair', html, { large: true });
  } catch (err) {
    openModal('Erreur', `<div class="alert alert-error">${escapeHtml(err.message)}</div>`);
  }
}

