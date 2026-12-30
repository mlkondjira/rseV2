/* ===================================================================
   app.js — Point d'entrée principal, routeur de pages, auth
   =================================================================== */

// ---------- Page router ----------
const PAGES = {
  dashboard:  { render: renderDashboard,  title: 'Tableau de bord',       roles: ['hr_admin', 'store_manager'] },
  employees:  { render: renderEmployees,  title: 'Employés',              roles: ['hr_admin', 'store_manager'] },
  posts:      { render: renderPosts,      title: 'Publications',          roles: ['hr_admin', 'store_manager'] },
  schedules:  { render: renderSchedules,  title: 'Plannings',             roles: ['hr_admin', 'store_manager'] },
  absences:   { render: renderAbsences,   title: 'Imprévus & Absences',   roles: ['hr_admin', 'store_manager'] },
  emergency:  { render: renderEmergency,  title: 'Urgences & SST',        roles: ['hr_admin', 'store_manager'] },
  audit:      { render: renderAudit,      title: 'Journal d\'audit',      roles: ['hr_admin'] },
};

let _currentPage = null;

function navigateTo(pageId) {
  const page = PAGES[pageId];
  if (!page) return;
  // Check permission
  const role = Auth.user?.role;
  if (!page.roles.includes(role)) { showToast('Accès non autorisé', 'error'); return; }

  _currentPage = pageId;

  // Update nav active state
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.page === pageId);
  });

  // Show/hide mobile sidebar
  closeSidebar();

  // Render page
  el('page-container').innerHTML = '<div class="loading-state"><div class="spinner spinner-dark"></div> Chargement…</div>';
  page.render();
}

// ---------- Show/hide app vs login ----------
function showApp() {
  el('login-screen').classList.add('hidden');
  el('app').classList.remove('hidden');
  connectAdminRealtime();
  setupSidebar();
  // Restrict nav based on role
  if (!Auth.isHrAdmin()) {
    // Managers can see employees (their scope) but not audit logs
    el('nav-audit')?.classList.add('hidden');
  }
  navigateTo('dashboard');
}

function showLoginScreen() {
  el('app').classList.add('hidden');
  el('login-screen').classList.remove('hidden');
  el('login-password').value = '';
  hide('login-error');
}

// ---------- Sidebar ----------
function setupSidebar() {
  const user = Auth.user;
  if (user) {
    el('sidebar-name').textContent = user.employeeNumber || '—';
    el('sidebar-role').textContent = roleLabel(user.role);
    el('sidebar-avatar').textContent = user.employeeNumber?.slice(0, 2).toUpperCase() || '?';
  }

  // Nav clicks
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.page));
  });

  el('sidebar-close-btn').addEventListener('click', closeSidebar);
  el('sidebar-overlay').addEventListener('click', closeSidebar);
  el('topbar-menu-btn').addEventListener('click', toggleSidebar);
  // setupSidebar peut être rappelé après chaque nouvelle connexion : affecter
  // onclick évite d'empiler plusieurs handlers et plusieurs confirmations.
  el('logout-btn').onclick = logout;
  el('modal-close-btn').addEventListener('click', closeModal);
  el('modal-overlay').addEventListener('click', (e) => { if (e.target === el('modal-overlay')) closeModal(); });
}

function toggleSidebar() {
  const sidebar = el('sidebar');
  const overlay = el('sidebar-overlay');
  sidebar.classList.toggle('open');
  overlay.classList.toggle('hidden');
}

function closeSidebar() {
  el('sidebar').classList.remove('open');
  el('sidebar-overlay').classList.add('hidden');
}

// ---------- Auth ----------
function logout() {
  if (!window.confirm('Voulez-vous vraiment vous déconnecter ?')) return;
  Auth.clear();
  showLoginScreen();
  showToast('Vous avez été déconnecté', 'default');
}

// ---------- Login form ----------
function initLogin() {
  initToggleEye('login-password', 'toggle-eye');

  el('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hide('login-error');

    const company = el('login-company').value.trim();
    const employee = el('login-employee').value.trim();
    const password = el('login-password').value;

    if (!company || !employee || !password) {
      el('login-error').textContent = 'Tous les champs sont obligatoires.';
      show('login-error'); return;
    }

    el('login-btn').disabled = true;
    show('login-spinner');
    el('login-btn-text').textContent = 'Connexion…';

    try {
      const user = await ApiAuth.login(company, employee, password);
      if (!['hr_admin', 'store_manager'].includes(user.role)) {
        Auth.clear();
        el('login-error').textContent = 'Ce panneau est réservé aux Admins RH et Managers. Les employés utilisent l\'application mobile.';
        show('login-error'); return;
      }
      showApp();
    } catch (err) {
      const msgs = {
        AUTH_INVALID_CREDENTIALS: 'Code entreprise, matricule ou mot de passe incorrect.',
        AUTH_LOCKED: 'Compte bloqué temporairement. Réessayez dans 15 minutes.',
        AUTH_ACCOUNT_DISABLED: 'Votre accès n\'est plus actif. Contactez vos RH.',
        COMPANY_SUSPENDED: 'L\'accès de votre entreprise est suspendu.',
        RATE_LIMITED: 'Trop de tentatives. Patientez quelques minutes.',
      };
      el('login-error').textContent = msgs[err.code] || err.message;
      show('login-error');
    } finally {
      el('login-btn').disabled = false;
      hide('login-spinner');
      el('login-btn-text').textContent = 'Se connecter';
    }
  });
}

// ---------- Init ----------
(function init() {
  initLogin();

  if (Auth.load() && Auth.token && ['hr_admin', 'store_manager'].includes(Auth.user?.role)) {
    showApp();
  } else {
    Auth.clear();
    showLoginScreen();
  }

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
})();
