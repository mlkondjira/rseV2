/* ===================================================================
   pages/dashboard.js — Tableau de bord enrichi (Phase 3)
   =================================================================== */

async function renderDashboard() {
  el('topbar-title').textContent = 'Tableau de bord';
  el('topbar-actions').innerHTML = '';

  const container = el('page-container');
  container.innerHTML = `
    <div class="section-header" style="margin-bottom:28px;">
      <div>
        <div class="section-title">Bonjour, <span id="dash-name">—</span> 👋</div>
        <div class="section-subtitle" id="dash-subtitle">Voici un aperçu de votre activité</div>
      </div>
      <div style="font-size:13px;color:var(--text-muted);">${new Date().toLocaleDateString('fr-FR', { weekday:'long', day:'2-digit', month:'long', year:'numeric' })}</div>
    </div>

    <!-- Stats -->
    <div class="stats-grid" id="stats-grid">
      ${Array(6).fill(0).map(() => `
        <div class="stat-card">
          <div class="stat-icon" style="background:#f1f5f9;width:48px;height:48px;border-radius:12px;animation:shimmer 1.5s infinite"></div>
          <div style="flex:1;">
            <div style="height:28px;background:#f1f5f9;border-radius:6px;width:60%;margin-bottom:8px;animation:shimmer 1.5s infinite"></div>
            <div style="height:14px;background:#f1f5f9;border-radius:4px;width:80%;animation:shimmer 1.5s infinite"></div>
          </div>
        </div>`).join('')}
    </div>

    <!-- Row 2: Quick actions + recent activity -->
    <div class="grid-2">
      <div>
        <div class="card">
          <div class="card-header"><span class="card-title">Actions rapides</span></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;" id="dash-actions"></div>
        </div>
      </div>
      <div>
        <div class="card">
          <div class="card-header">
            <span class="card-title">Activité récente</span>
            <button class="btn btn-ghost btn-sm" onclick="navigateTo('audit')">Tout voir →</button>
          </div>
          <div class="card-body" style="padding:0 24px;">
            <div id="dash-activity" class="log-list">
              ${Array(5).fill('<div class="log-item"><div class="log-dot" style="background:#f1f5f9;"></div><div style="flex:1;"><div style="height:12px;background:#f1f5f9;border-radius:4px;width:70%;margin-bottom:6px;animation:shimmer 1.5s infinite"></div><div style="height:10px;background:#f1f5f9;border-radius:4px;width:40%;animation:shimmer 1.5s infinite"></div></div></div>').join('')}
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Row 3: Trends -->
    <div class="grid-2" style="margin-top:20px;">
      <div>
        <div class="card" id="dash-absences-trend">
          <div class="card-header">
            <span class="card-title">📊 Tendances des absences (7 derniers jours)</span>
          </div>
          <div class="card-body" style="min-height:180px;display:flex;align-items:center;justify-content:center;">
            <div class="spinner spinner-dark"></div>
          </div>
        </div>
      </div>
      <div>
        <div class="card" id="dash-ack-rates">
          <div class="card-header">
            <span class="card-title">✅ Taux d'accusé de réception</span>
          </div>
          <div class="card-body" style="min-height:180px;display:flex;align-items:center;justify-content:center;">
            <div class="spinner spinner-dark"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Row 4: Polls + Shifts coverage -->
    <div class="grid-2" style="margin-top:20px;">
      <div>
        <div class="card" id="dash-polls">
          <div class="card-header">
            <span class="card-title">📋 Sondages actifs</span>
            <button class="btn btn-ghost btn-sm" onclick="navigateTo('posts')">Voir les publications →</button>
          </div>
          <div class="card-body" style="min-height:140px;display:flex;align-items:center;justify-content:center;">
            <div class="spinner spinner-dark"></div>
          </div>
        </div>
      </div>
      <div>
        <div class="card" id="dash-shifts-coverage">
          <div class="card-header">
            <span class="card-title">📅 Couverture Shifts (cette semaine)</span>
            <button class="btn btn-ghost btn-sm" onclick="navigateTo('schedules')">Plannings →</button>
          </div>
          <div class="card-body" style="min-height:140px;display:flex;align-items:center;justify-content:center;">
            <div class="spinner spinner-dark"></div>
          </div>
        </div>
      </div>
    </div>

    <style>
      @keyframes shimmer { 0%,100% { opacity:1; } 50% { opacity:0.5; } }
      .dash-bar-chart { display:flex; align-items:flex-end; gap:6px; height:120px; padding:0 4px; }
      .dash-bar-col { display:flex; flex-direction:column; align-items:center; flex:1; gap:4px; }
      .dash-bar { border-radius:6px 6px 0 0; width:100%; min-height:4px; transition: height 0.4s ease; }
      .dash-bar-label { font-size:11px; color:var(--text-muted); font-weight:600; }
      .dash-bar-value { font-size:12px; font-weight:700; color:var(--text); }
      .dash-progress-row { display:flex; align-items:center; gap:12px; padding:8px 0; border-bottom:1px solid #f1f5f9; }
      .dash-progress-row:last-child { border-bottom:none; }
      .dash-progress-label { font-size:13px; font-weight:600; color:var(--text); min-width:140px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .dash-progress-track { flex:1; height:8px; background:#f1f5f9; border-radius:4px; overflow:hidden; }
      .dash-progress-fill { height:100%; border-radius:4px; transition: width 0.6s ease; }
      .dash-progress-pct { font-size:13px; font-weight:700; min-width:44px; text-align:right; }
      .poll-mini-card { background:#f8fafc; border-radius:10px; padding:12px 16px; margin-bottom:8px; border:1px solid #e2e8f0; }
      .poll-mini-card:last-child { margin-bottom:0; }
      .poll-mini-title { font-size:14px; font-weight:700; color:var(--text); margin-bottom:4px; }
      .poll-mini-meta { font-size:12px; color:var(--text-muted); }
      .shift-day-summary { display:flex; align-items:center; gap:10px; padding:6px 0; }
      .shift-day-label { font-size:13px; font-weight:600; color:var(--text); min-width:80px; }
      .shift-day-count { font-size:13px; font-weight:700; }
      .shift-day-bar { flex:1; height:6px; background:#f1f5f9; border-radius:3px; overflow:hidden; }
      .shift-day-fill { height:100%; border-radius:3px; background: linear-gradient(90deg, var(--primary), var(--secondary)); transition: width 0.5s ease; }
    </style>
  `;

  // Set name
  const user = Auth.user;
  el('dash-name').textContent = user?.firstName ? `${user.firstName}` : (user?.employeeNumber || '…');

  // Quick actions
  const actions = [
    { label: '+ Publier une annonce', icon: '📢', page: 'posts', action: 'new', color: 'var(--primary)' },
    { label: '+ Ajouter un employé', icon: '👤', page: 'employees', action: 'new', color: 'var(--success)' },
    { label: '📂 Importer un CSV', icon: null, page: 'employees', action: 'import', color: 'var(--info)' },
    { label: '📅 Créer un planning', icon: null, page: 'schedules', action: 'new', color: 'var(--warning)' },
    { label: '🚨 Contacts d\'urgence', icon: null, page: 'emergency', action: null, color: 'var(--danger)' },
  ].filter(a => Auth.isHrAdmin() || (a.page !== 'employees'));

  el('dash-actions').innerHTML = actions.map((a, i) => `
    <button class="btn btn-outline" style="justify-content:flex-start;height:44px;font-size:14px;gap:10px;" data-dash-action="${i}">
      <span style="font-size:18px;">${a.icon || '→'}</span> ${a.label}
    </button>`).join('');

  el('dash-actions').querySelectorAll('[data-dash-action]').forEach(btn => {
    const a = actions[parseInt(btn.dataset.dashAction)];
    btn.addEventListener('click', () => { navigateTo(a.page); if (a.action === 'new') setTimeout(() => { const nb = el(`${a.page}-new-btn`); if (nb) nb.click(); }, 200); });
  });

  // Load real data
  try {
    const monday = isoMonday();
    const sunday = new Date(new Date(monday));
    sunday.setDate(sunday.getDate() + 6);
    const sundayStr = sunday.toISOString().split('T')[0];

    const [usersData, postsData, schedulesData, auditData, absencesData, shiftsData, swapsData] = await Promise.allSettled([
      Auth.isHrAdmin() ? ApiUsers.list({ limit: 1, page: 1 }) : Promise.resolve(null),
      ApiPosts.feed({ limit: 20 }),
      ApiSchedules.list(),
      Auth.isHrAdmin() ? ApiAudit.list({ limit: 5 }) : Promise.resolve(null),
      ApiAbsences.list({ status: 'pending' }),
      ApiShifts.list({ startDate: monday, endDate: sundayStr }),
      ApiShifts.listSwaps({ scope: 'managed' }),
    ]);

    // Stats
    const totalUsers = usersData.value?.total ?? '—';
    const totalPosts = postsData.value?.items?.length ?? '—';
    const activeSchedules = schedulesData.value?.items?.filter(s => s.status === 'published').length ?? '—';
    const pendingAbsences = absencesData.value?.total ?? absencesData.value?.items?.length ?? 0;
    const weekShifts = Array.isArray(shiftsData.value) ? shiftsData.value.length : 0;
    const pendingSwaps = Array.isArray(swapsData.value) ? swapsData.value.filter(s => s.status === 'pending_peer' || s.status === 'pending_manager').length : 0;

    el('stats-grid').innerHTML = `
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('employees')">
        <div class="stat-icon purple"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
        <div class="stat-info"><div class="stat-value">${totalUsers}</div><div class="stat-label">Employés</div></div>
      </div>
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('posts')">
        <div class="stat-icon blue"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
        <div class="stat-info"><div class="stat-value">${totalPosts}</div><div class="stat-label">Publications récentes</div></div>
      </div>
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('schedules')">
        <div class="stat-icon green"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
        <div class="stat-info"><div class="stat-value">${activeSchedules}</div><div class="stat-label">Plannings actifs</div></div>
      </div>
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('absences')">
        <div class="stat-icon orange" style="${pendingAbsences > 0 ? 'background: #ef4444;' : ''}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div>
        <div class="stat-info"><div class="stat-value" style="${pendingAbsences > 0 ? 'color: #ef4444; font-weight:800;' : ''}">${pendingAbsences}</div><div class="stat-label">${pendingAbsences > 0 ? 'Imprévus à traiter ⚠️' : 'Aucun imprévu'}</div></div>
      </div>
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('schedules')">
        <div class="stat-icon" style="background:linear-gradient(135deg,var(--primary),var(--secondary));"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg></div>
        <div class="stat-info"><div class="stat-value">${weekShifts}</div><div class="stat-label">Shifts cette semaine</div></div>
      </div>
      <div class="stat-card" style="cursor:pointer" onclick="navigateTo('schedules')">
        <div class="stat-icon" style="background:${pendingSwaps > 0 ? '#f59e0b' : '#10b981'};"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/></svg></div>
        <div class="stat-info"><div class="stat-value" style="${pendingSwaps > 0 ? 'color:#f59e0b;font-weight:800;' : ''}">${pendingSwaps}</div><div class="stat-label">${pendingSwaps > 0 ? 'Échanges en attente' : 'Aucun échange en attente'}</div></div>
      </div>`;

    // Activity log
    if (auditData?.value?.items?.length > 0) {
      el('dash-activity').innerHTML = auditData.value.items.map(log => `
        <div class="log-item">
          <div class="log-dot"></div>
          <div>
            <div class="log-action">${escapeHtml(log.action)}</div>
            <div class="log-meta">${escapeHtml(log.actor?.employeeNumber || '—')} · ${formatRelative(log.createdAt)}</div>
          </div>
        </div>`).join('');
    } else if (!Auth.isHrAdmin()) {
      el('dash-activity').innerHTML = '<div class="empty-state" style="padding:20px 0"><div class="empty-desc">Journal disponible pour les Admin RH</div></div>';
    } else {
      el('dash-activity').innerHTML = '<div class="empty-state" style="padding:20px 0"><div class="empty-desc">Aucune activité récente</div></div>';
    }

    // ---- Absences Trend Bar Chart (7 last days) ----
    renderAbsencesTrend(absencesData);

    // ---- Acknowledgements rates ----
    renderAckRates(postsData);

    // ---- Active Polls ----
    renderActivePolls(postsData);

    // ---- Shifts coverage this week ----
    renderShiftsCoverage(shiftsData, monday);

  } catch (e) {
    console.error('Dashboard error:', e);
  }
}

// ---------- Absences trend chart ----------
async function renderAbsencesTrend(absencesDataSettled) {
  const card = el('dash-absences-trend');
  if (!card) return;

  try {
    // Fetch all absences for the last 7 days
    const today = new Date();
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      days.push({
        date: d.toISOString().split('T')[0],
        label: d.toLocaleDateString('fr-FR', { weekday: 'short' }),
        count: 0,
      });
    }

    // Try fetching all recent absences
    let allAbsences = [];
    try {
      const res = await ApiAbsences.list({ limit: 200 });
      allAbsences = res.items || res || [];
    } catch (_) {}

    // Count per day
    allAbsences.forEach(a => {
      const aDate = (a.date || a.createdAt || a.created_at || '').split('T')[0];
      const day = days.find(d => d.date === aDate);
      if (day) day.count++;
    });

    const max = Math.max(...days.map(d => d.count), 1);

    card.querySelector('.card-body').innerHTML = `
      <div style="padding:8px 0;">
        <div class="dash-bar-chart">
          ${days.map(d => {
            const h = Math.max((d.count / max) * 100, 4);
            const color = d.count === 0 ? '#e4e7ec' : (d.count >= 3 ? 'var(--danger)' : d.count >= 2 ? 'var(--warning)' : 'var(--primary)');
            return `<div class="dash-bar-col">
              <div class="dash-bar-value">${d.count || ''}</div>
              <div class="dash-bar" style="height:${h}%;background:${color};"></div>
              <div class="dash-bar-label">${d.label}</div>
            </div>`;
          }).join('')}
        </div>
        <div style="text-align:center;margin-top:12px;font-size:12px;color:var(--text-muted);">
          Total sur 7 jours : <strong style="color:var(--text);">${days.reduce((s, d) => s + d.count, 0)}</strong> déclaration${days.reduce((s, d) => s + d.count, 0) !== 1 ? 's' : ''}
        </div>
      </div>
    `;
  } catch (_) {
    card.querySelector('.card-body').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Données indisponibles</div>';
  }
}

// ---------- Acknowledgement rates ----------
async function renderAckRates(postsDataSettled) {
  const card = el('dash-ack-rates');
  if (!card) return;

  try {
    const allPosts = [...(postsDataSettled.value?.pinned ?? []), ...(postsDataSettled.value?.items ?? [])];
    const ackPosts = allPosts.filter(p => p.requiresAcknowledgement || p.requires_acknowledgement);

    if (ackPosts.length === 0) {
      card.querySelector('.card-body').innerHTML = `
        <div style="padding:20px;text-align:center;">
          <div style="font-size:28px;margin-bottom:8px;">✅</div>
          <div style="font-size:14px;color:var(--text-muted);">Aucune publication avec accusé de réception obligatoire dans le fil récent</div>
        </div>
      `;
      return;
    }

    // Fetch acknowledgement stats for each post
    const statsPromises = ackPosts.slice(0, 5).map(async (post) => {
      try {
        const stats = await ApiPosts.getAcknowledgements(post.id);
        return {
          title: post.title || 'Sans titre',
          rate: stats.complianceRate ?? (stats.signedCount / Math.max(stats.totalAudience, 1) * 100),
          signed: stats.signedCount ?? 0,
          total: stats.totalAudience ?? 0,
        };
      } catch (_) {
        return { title: post.title || 'Sans titre', rate: 0, signed: 0, total: 0 };
      }
    });

    const stats = await Promise.all(statsPromises);

    card.querySelector('.card-body').innerHTML = `
      <div style="padding:4px 0;">
        ${stats.map(s => {
          const pct = Math.round(s.rate);
          const color = pct >= 80 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444';
          return `<div class="dash-progress-row">
            <div class="dash-progress-label" title="${escapeHtml(s.title)}">${escapeHtml(s.title)}</div>
            <div class="dash-progress-track"><div class="dash-progress-fill" style="width:${pct}%;background:${color};"></div></div>
            <div class="dash-progress-pct" style="color:${color};">${pct}%</div>
          </div>`;
        }).join('')}
        <div style="margin-top:8px;font-size:12px;color:var(--text-muted);text-align:right;">
          ${stats.length} publication${stats.length > 1 ? 's' : ''} avec accusé obligatoire
        </div>
      </div>
    `;
  } catch (_) {
    card.querySelector('.card-body').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Données indisponibles</div>';
  }
}

// ---------- Active Polls ----------
async function renderActivePolls(postsDataSettled) {
  const card = el('dash-polls');
  if (!card) return;

  try {
    const allPosts = [...(postsDataSettled.value?.pinned ?? []), ...(postsDataSettled.value?.items ?? [])];
    const pollPosts = allPosts.filter(p => p.poll);

    if (pollPosts.length === 0) {
      card.querySelector('.card-body').innerHTML = `
        <div style="padding:20px;text-align:center;">
          <div style="font-size:28px;margin-bottom:8px;">📋</div>
          <div style="font-size:14px;color:var(--text-muted);">Aucun sondage actif</div>
        </div>
      `;
      return;
    }

    card.querySelector('.card-body').innerHTML = pollPosts.slice(0, 4).map(post => {
      const poll = post.poll;
      const expired = poll.expiresAt && new Date(poll.expiresAt) < new Date();
      const totalVotes = poll.totalVotes || poll.options?.reduce((s, o) => s + (o.voteCount || 0), 0) || 0;

      return `<div class="poll-mini-card">
        <div class="poll-mini-title">${escapeHtml(post.title || 'Sondage')}</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span class="badge ${expired ? 'badge-neutral' : 'badge-success'}" style="font-size:11px;">${expired ? 'Terminé' : '🟢 En cours'}</span>
          <span class="poll-mini-meta">🗳️ ${totalVotes} vote${totalVotes !== 1 ? 's' : ''}</span>
          ${poll.expiresAt ? `<span class="poll-mini-meta">⏰ ${expired ? 'Expiré' : 'Expire le'} ${formatDate(poll.expiresAt)}</span>` : ''}
        </div>
        ${poll.options ? `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
          ${poll.options.slice(0, 4).map(o => {
            const pct = totalVotes > 0 ? Math.round((o.voteCount || 0) / totalVotes * 100) : 0;
            return `<span style="font-size:11px;background:var(--primary-light);color:var(--primary-dark);padding:2px 8px;border-radius:12px;font-weight:600;">${escapeHtml(o.label)} (${pct}%)</span>`;
          }).join('')}
        </div>` : ''}
      </div>`;
    }).join('');
  } catch (_) {
    card.querySelector('.card-body').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Données indisponibles</div>';
  }
}

// ---------- Shifts Coverage ----------
async function renderShiftsCoverage(shiftsDataSettled, monday) {
  const card = el('dash-shifts-coverage');
  if (!card) return;

  try {
    const shifts = Array.isArray(shiftsDataSettled.value) ? shiftsDataSettled.value : [];
    const dayLabels = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    const days = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      const dayShifts = shifts.filter(s => s.date === dateStr);
      days.push({
        label: dayLabels[i],
        date: dateStr,
        count: dayShifts.length,
        totalHours: dayShifts.reduce((sum, s) => {
          const [sh, sm] = (s.startTime || '08:00').split(':').map(Number);
          const [eh, em] = (s.endTime || '16:00').split(':').map(Number);
          return sum + ((eh * 60 + em) - (sh * 60 + sm) - (s.breakMinutes || 0)) / 60;
        }, 0),
      });
    }

    const maxCount = Math.max(...days.map(d => d.count), 1);
    const totalShifts = days.reduce((s, d) => s + d.count, 0);
    const totalHours = days.reduce((s, d) => s + d.totalHours, 0);

    card.querySelector('.card-body').innerHTML = `
      <div style="padding:4px 0;">
        ${days.map(d => `
          <div class="shift-day-summary">
            <div class="shift-day-label">${d.label}</div>
            <div class="shift-day-bar"><div class="shift-day-fill" style="width:${Math.round((d.count / maxCount) * 100)}%;"></div></div>
            <div class="shift-day-count" style="color:${d.count === 0 ? 'var(--text-muted)' : 'var(--text)'};">${d.count} shift${d.count !== 1 ? 's' : ''}</div>
          </div>
        `).join('')}
        <div style="display:flex;gap:16px;margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9;">
          <div style="font-size:12px;color:var(--text-muted);">Total : <strong style="color:var(--text);">${totalShifts}</strong> shifts</div>
          <div style="font-size:12px;color:var(--text-muted);">≈ <strong style="color:var(--text);">${totalHours.toFixed(0)}</strong> h planifiées</div>
        </div>
      </div>
    `;
  } catch (_) {
    card.querySelector('.card-body').innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:13px;">Données indisponibles</div>';
  }
}
