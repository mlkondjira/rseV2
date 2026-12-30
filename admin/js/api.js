/* ===================================================================
   api.js — Client API centralisé pour le Back-Office RSE
   =================================================================== */

const configuredApiBase = document.querySelector('meta[name="rse-api-base"]')?.content?.trim();
const isLocalPortal = window.location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(window.location.hostname);
const API_BASE = new URL(configuredApiBase || (isLocalPortal
  ? 'http://localhost:3000/api/v1'
  : new URL('/api/v1', window.location.origin).toString()), window.location.href).toString().replace(/\/+$/, '');
const SOCKET_CLIENT_URL = `${new URL(API_BASE).origin}/socket.io/socket.io.js`;
let socketClientPromise = null;

function ensureSocketClient() {
  if (typeof window.io === 'function') return Promise.resolve(true);
  if (socketClientPromise) return socketClientPromise;
  socketClientPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = SOCKET_CLIENT_URL;
    script.onload = () => resolve(typeof window.io === 'function');
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return socketClientPromise;
}
let adminRealtimeSocket = null;

function connectAdminRealtime() {
  if (!Auth.token) return;
  void ensureSocketClient().then((loaded) => {
    if (!loaded || !Auth.token) return;
    disconnectAdminRealtime();
    adminRealtimeSocket = window.io(new URL(API_BASE).origin, {
      transports: ['websocket'],
      auth: { token: Auth.token },
    });
    adminRealtimeSocket.on('absence:new', () => {
      showToast('Nouveau signalement d’imprévu reçu.', 'warning');
      if (typeof _currentPage !== 'undefined' && _currentPage === 'absences') loadAbsencesData();
    });
    adminRealtimeSocket.on('shift-swap:new', ({ status }) => {
      showToast(status === 'pending_manager' ? 'Un échange attend votre validation.' : 'Une proposition d’échange a été publiée.', 'warning');
      if (typeof _currentPage !== 'undefined' && _currentPage === 'schedules' && _schedState.activeTab === 'swaps') loadSwapsList();
      if (typeof _currentPage !== 'undefined' && _currentPage === 'dashboard') renderDashboard();
    });
    adminRealtimeSocket.on('shift-swap:updated', () => {
      if (typeof _currentPage !== 'undefined' && _currentPage === 'schedules' && _schedState.activeTab === 'swaps') loadSwapsList();
    });
  });
}

function disconnectAdminRealtime() {
  if (!adminRealtimeSocket) return;
  adminRealtimeSocket.removeAllListeners();
  adminRealtimeSocket.disconnect();
  adminRealtimeSocket = null;
}

// ---------- Token storage ----------
const Auth = {
  token: null,
  user: null,

  save(token, user) {
    this.token = token;
    this.user = user;
    try { localStorage.setItem('rse_token', token); localStorage.setItem('rse_user', JSON.stringify(user)); } catch (_) {}
  },

  load() {
    try {
      this.token = localStorage.getItem('rse_token');
      const u = localStorage.getItem('rse_user');
      this.user = u ? JSON.parse(u) : null;
    } catch (_) {}
    return !!(this.token && this.user);
  },

  clear() {
    disconnectAdminRealtime();
    this.token = null;
    this.user = null;
    try { localStorage.removeItem('rse_token'); localStorage.removeItem('rse_user'); } catch (_) {}
  },

  isHrAdmin() { return this.user?.role === 'hr_admin'; },
  isManager() { return this.user?.role === 'store_manager'; },
};

// ---------- Core fetch ----------
async function apiFetch(path, { method = 'GET', body, isText = false } = {}) {
  const headers = { 'Accept': 'application/json' };
  if (Auth.token) headers['Authorization'] = `Bearer ${Auth.token}`;
  if (body !== undefined && !isText) headers['Content-Type'] = 'application/json';
  if (isText) headers['Content-Type'] = 'text/csv';

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : (isText ? body : JSON.stringify(body)),
    signal: AbortSignal.timeout(20000),
  });

  let json = null;
  try { const text = await res.text(); json = text ? JSON.parse(text) : null; } catch (_) {}

  if (!res.ok) {
    const msg = json?.error?.message ?? `Erreur HTTP ${res.status}`;
    const code = json?.error?.code ?? `HTTP_${res.status}`;
    // Une réponse 403 peut simplement signifier « action interdite » (ex. rôle
    // RH sur une décision réservée au manager) : elle ne doit pas fermer la session.
    // Seuls une session invalide/expirée ou une entreprise suspendue la terminent.
    const sessionEnded = res.status === 401 || code === 'COMPANY_SUSPENDED';
    if (sessionEnded && code !== 'AUTH_INVALID_CREDENTIALS') {
      Auth.clear();
      showLoginScreen();
    }
    const err = new Error(msg);
    err.code = code;
    err.status = res.status;
    err.details = json?.error?.details;
    throw err;
  }
  return json;
}

// ---------- Auth ----------
const ApiAuth = {
  async login(companyCode, employeeNumber, password) {
    const data = await apiFetch('/auth/login', { method: 'POST', body: { companyCode, employeeNumber, password } });
    let payload = {};
    try {
      payload = JSON.parse(atob(data.accessToken.split('.')[1]));
    } catch (_) {}
    const user = {
      id: data.user?.id || payload.sub,
      role: data.user?.role || payload.app_role || payload.role,
      companyId: data.user?.companyId || payload.cid || payload.companyId,
      storeId: data.user?.storeId || payload.storeId,
      departmentId: data.user?.departmentId,
      firstName: data.user?.firstName || '',
      lastName: data.user?.lastName || '',
      employeeNumber,
      companyCode,
    };
    Auth.save(data.accessToken, user);
    return user;
  },
};

// ---------- Org ----------
const ApiOrg = {
  async get() { return apiFetch('/org'); },
  async createDepartment(storeId, name) {
    return apiFetch('/org/departments', { method: 'POST', body: { storeId, name } });
  },
};

// ---------- Employees ----------
const ApiUsers = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.search || params.q) qs.set('q', params.q || params.search);
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.role) qs.set('role', params.role);
    if (params.status) qs.set('status', params.status);
    return apiFetch(`/users?${qs}`);
  },

  async getOne(id) { return apiFetch(`/users/${id}`); },

  async create(data) { return apiFetch('/users', { method: 'POST', body: data }); },

  async update(id, data) { return apiFetch(`/users/${id}`, { method: 'PATCH', body: data }); },

  async setStatus(id, status) { return apiFetch(`/users/${id}/status`, { method: 'PATCH', body: { status } }); },

  async resetPassword(id) { return apiFetch(`/users/${id}/reset-password`, { method: 'POST' }); },

  async unlock(id) { return apiFetch(`/users/${id}/unlock`, { method: 'POST' }); },

  async importCsv(csvText, countryCode) {
    const qs = countryCode ? `?countryCode=${encodeURIComponent(countryCode)}` : '';
    return apiFetch(`/users/import${qs}`, { method: 'POST', body: csvText, isText: true });
  },

  async importCsvDryRun(csvText, countryCode) {
    const qs = new URLSearchParams({ dryRun: 'true' });
    if (countryCode) qs.set('countryCode', countryCode);
    return apiFetch(`/users/import?${qs}`, { method: 'POST', body: csvText, isText: true });
  },

  async directory(params = {}) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.q) qs.set('q', params.q);
    return apiFetch(`/users/directory?${qs}`);
  },
};

// ---------- Posts ----------
const ApiPosts = {
  async feed(params = {}) {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', params.limit);
    if (params.scope) qs.set('scope', params.scope);
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.q) qs.set('q', params.q);
    if (params.pinned) qs.set('pinned', 'true');
    return apiFetch(`/posts?${qs}`);
  },

  async create(data) { return apiFetch('/posts', { method: 'POST', body: data }); },

  async getStats(id) { return apiFetch(`/posts/${id}/stats`); },

  async getAcknowledgements(id) { return apiFetch(`/posts/${id}/acknowledgements`); },

  async getPollResults(id) { return apiFetch(`/posts/${id}/poll-results`); },

  async vote(id, optionId) { return apiFetch(`/posts/${id}/vote`, { method: 'POST', body: { optionId } }); },
};

// ---------- Schedules ----------
const ApiSchedules = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.week || params.weekStart) qs.set('week', params.week || params.weekStart);
    return apiFetch(`/schedules?${qs}`);
  },

  async create(data) { return apiFetch('/schedules', { method: 'POST', body: data }); },

  async update(id, data) { return apiFetch(`/schedules/${id}`, { method: 'PATCH', body: data }); },

  async delete(id) { return apiFetch(`/schedules/${id}`, { method: 'DELETE' }); },
};

// ---------- Shifts & Swaps (Phase 3) ----------
const ApiShifts = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.userId) qs.set('userId', params.userId);
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    return apiFetch(`/shifts?${qs}`);
  },

  async create(data) { return apiFetch('/shifts', { method: 'POST', body: data }); },

  async importCsv(csv, dryRun = false) {
    return apiFetch(`/shifts/import?dryRun=${dryRun}`, { method: 'POST', body: csv, isText: true });
  },

  async update(id, data) { return apiFetch(`/shifts/${id}`, { method: 'PATCH', body: data }); },

  async delete(id) { return apiFetch(`/shifts/${id}`, { method: 'DELETE' }); },

  async acknowledge(id) { return apiFetch(`/shifts/${id}/acknowledge`, { method: 'POST' }); },

  async listSwaps(params = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.scope) qs.set('scope', params.scope);
    return apiFetch(`/shifts/swaps?${qs}`);
  },

  async createSwap(data) { return apiFetch('/shifts/swaps', { method: 'POST', body: data }); },

  async peerRespond(id, accept, counterShiftId) {
    return apiFetch(`/shifts/swaps/${id}/peer-respond`, { method: 'POST', body: { accept, counterShiftId } });
  },

  async decideSwap(id, status, managerComment) {
    return apiFetch(`/shifts/swaps/${id}/decide`, { method: 'POST', body: { status, managerComment } });
  },
};

// ---------- Emergency Contacts (Phase 4) ----------
const ApiEmergency = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.category) qs.set('category', params.category);
    return apiFetch(`/emergency-contacts?${qs}`);
  },

  async create(data) { return apiFetch('/emergency-contacts', { method: 'POST', body: data }); },

  async update(id, data) { return apiFetch(`/emergency-contacts/${id}`, { method: 'PATCH', body: data }); },

  async delete(id) { return apiFetch(`/emergency-contacts/${id}`, { method: 'DELETE' }); },

};

// ---------- Media ----------
const ApiMedia = {
  async getUploadUrl(mimeType, sizeBytes) {
    return apiFetch('/media/upload-url', { method: 'POST', body: { mimeType, sizeBytes } });
  },

  async uploadToStorage(signedUrl, file, onProgress, mimeType = file.type) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', signedUrl);
      xhr.setRequestHeader('Content-Type', mimeType);
      if (onProgress) xhr.upload.addEventListener('progress', (e) => onProgress(e.loaded / e.total));
      xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload HTTP ${xhr.status}`)));
      xhr.onerror = () => reject(new Error('Erreur réseau upload'));
      xhr.send(file);
    });
  },
};

// ---------- Audit ----------
const ApiAudit = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.limit) qs.set('limit', params.limit);
    if (params.action) qs.set('action', params.action);
    return apiFetch(`/audit-logs?${qs}`);
  },
};

// ---------- Absences & Imprévus ----------
const ApiAbsences = {
  async list(params = {}) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.status) qs.set('status', params.status);
    if (params.type) qs.set('type', params.type);
    if (params.storeId) qs.set('storeId', params.storeId);
    return apiFetch(`/absences?${qs}`);
  },

  async create(data) {
    return apiFetch('/absences', { method: 'POST', body: data });
  },

  async updateStatus(id, status, managerNote) {
    return apiFetch(`/absences/${id}/status`, {
      method: 'PATCH',
      body: { status, managerNote },
    });
  },
};

