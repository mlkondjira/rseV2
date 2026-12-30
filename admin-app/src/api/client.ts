import { io, type Socket } from 'socket.io-client';
import type {
  AbsenceItem,
  AuditLog,
  AuthUser,
  EmergencyContact,
  Employee,
  OrgData,
  PostItem,
  ScheduleDoc,
  ShiftItem,
  ShiftSwap,
  UserRole,
  UserStatus,
} from '../types';

const envUrl = import.meta.env.VITE_API_URL as string | undefined;
const metaUrl = document.querySelector('meta[name="rse-api-base"]')?.getAttribute('content')?.trim();
const isDev = import.meta.env.DEV;
const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);

export const API_BASE = new URL(
  envUrl?.trim() || metaUrl || (isDev ? '/api/v1' : isLocal ? 'http://localhost:3000/api/v1' : '/api/v1'),
  window.location.href,
)
  .toString()
  .replace(/\/+$/, '');

export const API_ORIGIN = new URL(API_BASE).origin;

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let currentToken: string | null = null;
let currentRefreshToken: string | null = null;
let onSessionEnded: (() => void) | null = null;
let onTokensUpdated: ((accessToken: string, refreshToken?: string) => void) | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setApiToken(token: string | null) {
  currentToken = token;
}

export function setApiRefreshToken(token: string | null) {
  currentRefreshToken = token;
}

export function setSessionEndedHandler(handler: (() => void) | null) {
  onSessionEnded = handler;
}

export function setTokensUpdatedHandler(handler: ((accessToken: string, refreshToken?: string) => void) | null) {
  onTokensUpdated = handler;
}

async function tryRefreshAccessToken(): Promise<string | null> {
  if (!currentRefreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: currentRefreshToken }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { accessToken?: string; refreshToken?: string };
      if (!data.accessToken) return null;
      currentToken = data.accessToken;
      if (data.refreshToken) currentRefreshToken = data.refreshToken;
      onTokensUpdated?.(data.accessToken, data.refreshToken);
      return data.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

interface FetchOptions {
  method?: string;
  body?: unknown;
  isText?: boolean;
  _retried?: boolean;
}

export async function apiFetch<T = unknown>(path: string, opts: FetchOptions = {}): Promise<T> {
  const { method = 'GET', body, isText = false, _retried = false } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (currentToken) headers.Authorization = `Bearer ${currentToken}`;
  if (body !== undefined && !isText) headers['Content-Type'] = 'application/json';
  if (isText) headers['Content-Type'] = 'text/csv';

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isText ? String(body) : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errObj = (json?.error ?? {}) as { code?: string; message?: string; details?: unknown };
    const code = errObj.code ?? `HTTP_${res.status}`;
    const message = errObj.message ?? `Erreur HTTP ${res.status}`;

    const canRefresh =
      res.status === 401 &&
      !_retried &&
      !path.startsWith('/auth/') &&
      Boolean(currentRefreshToken);

    if (canRefresh) {
      const nextToken = await tryRefreshAccessToken();
      if (nextToken) {
        return apiFetch<T>(path, { ...opts, _retried: true });
      }
    }

    const sessionEnded = res.status === 401 || code === 'COMPANY_SUSPENDED';
    if (sessionEnded && code !== 'AUTH_INVALID_CREDENTIALS' && !path.startsWith('/auth/logout')) {
      onSessionEnded?.();
    }
    throw new ApiError(message, code, res.status, errObj.details);
  }

  return json as T;
}

export function createRealtimeSocket(token: string): Socket {
  return io(API_ORIGIN, {
    transports: ['websocket'],
    auth: { token },
  });
}

export const ApiAuth = {
  async login(
    companyCode: string,
    employeeNumber: string,
    password: string,
  ): Promise<{ token: string; refreshToken?: string; user: AuthUser }> {
    const data = await apiFetch<{
      accessToken: string;
      refreshToken?: string;
      user?: {
        id?: string;
        role?: UserRole;
        companyId?: string | null;
        storeId?: string | null;
        departmentId?: string | null;
        firstName?: string;
        lastName?: string;
      };
    }>('/auth/login', { method: 'POST', body: { companyCode, employeeNumber, password } });

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(atob(data.accessToken.split('.')[1])) as Record<string, unknown>;
    } catch {
      payload = {};
    }

    const user: AuthUser = {
      id: data.user?.id ?? String(payload.sub ?? ''),
      role: (data.user?.role ?? payload.app_role ?? payload.role) as UserRole,
      companyId: data.user?.companyId ?? (payload.cid as string | null) ?? null,
      storeId: data.user?.storeId ?? null,
      departmentId: data.user?.departmentId ?? null,
      firstName: data.user?.firstName ?? '',
      lastName: data.user?.lastName ?? '',
      employeeNumber,
      companyCode,
    };

    return { token: data.accessToken, refreshToken: data.refreshToken, user };
  },

  async logout(refreshToken?: string | null): Promise<void> {
    if (!refreshToken) return;
    await apiFetch('/auth/logout', { method: 'POST', body: { refreshToken } }).catch(() => {});
  },
};

export const ApiOrg = {
  get: () => apiFetch<OrgData>('/org'),
  createDepartment: (storeId: string, name: string) =>
    apiFetch<{ id: string; name: string; storeId: string }>('/org/departments', { method: 'POST', body: { storeId, name } }),
};

export const ApiUsers = {
  list: (params: { page?: number; limit?: number; q?: string; storeId?: string; role?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.q) qs.set('q', params.q);
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.role) qs.set('role', params.role);
    if (params.status) qs.set('status', params.status);
    return apiFetch<{ items: Employee[]; total: number; page: number; limit: number }>(`/users?${qs}`);
  },
  create: (data: Record<string, unknown>) => apiFetch<Employee & { temporaryPassword?: string }>('/users', { method: 'POST', body: data }),
  update: (id: string, data: Record<string, unknown>) => apiFetch<Employee>(`/users/${id}`, { method: 'PATCH', body: data }),
  setStatus: (id: string, status: UserStatus) => apiFetch(`/users/${id}/status`, { method: 'PATCH', body: { status } }),
  resetPassword: (id: string) => apiFetch<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: 'POST' }),
  unlock: (id: string) => apiFetch(`/users/${id}/unlock`, { method: 'POST' }),
  importCsv: (csvText: string, countryCode: string, dryRun = false) => {
    const qs = new URLSearchParams();
    if (dryRun) qs.set('dryRun', 'true');
    if (countryCode) qs.set('countryCode', countryCode);
    return apiFetch<{
      total?: number;
      created?: number;
      preview?: Array<{ employeeNumber: string; firstName: string; lastName: string; role: string }>;
      credentials?: Array<{ employeeNumber: string; firstName: string; lastName: string; temporaryPassword: string }>;
    }>(`/users/import?${qs}`, { method: 'POST', body: csvText, isText: true });
  },
};

export const ApiPosts = {
  feed: (params: { limit?: number; scope?: string; cursor?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.scope) qs.set('scope', params.scope);
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.q) qs.set('q', params.q);
    return apiFetch<{ items: PostItem[]; nextCursor?: string | null }>(`/posts?${qs}`);
  },
  create: (data: Record<string, unknown>) => apiFetch<PostItem>('/posts', { method: 'POST', body: data }),
  getStats: (id: string) => apiFetch<{ viewedCount: number; audienceCount: number; readPercent: number }>(`/posts/${id}/stats`),
  getAcknowledgements: (id: string) =>
    apiFetch<{
      postTitle?: string;
      complianceRate: number;
      signedCount: number;
      pendingCount: number;
      totalAudience: number;
      signed: Array<{ firstName: string; lastName: string; employeeNumber: string; deptName?: string; storeName?: string; acknowledgedAt: string }>;
      pending: Array<{ firstName: string; lastName: string; employeeNumber: string; deptName?: string; storeName?: string; phone?: string }>;
    }>(`/posts/${id}/acknowledgements`),
  getPollResults: (id: string) =>
    apiFetch<{
      totalVotes: number;
      isExpired: boolean;
      options: Array<{ id: string; text: string; voteCount: number; percentage: number }>;
    }>(`/posts/${id}/poll-results`),
};

export const ApiSchedules = {
  list: (params: { storeId?: string; week?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.week) qs.set('week', params.week);
    return apiFetch<{ items: ScheduleDoc[] }>(`/schedules?${qs}`);
  },
  update: (id: string, data: Record<string, unknown>) => apiFetch(`/schedules/${id}`, { method: 'PATCH', body: data }),
  delete: (id: string) => apiFetch(`/schedules/${id}`, { method: 'DELETE' }),
};

export const ApiShifts = {
  list: async (params: { storeId?: string; startDate?: string; endDate?: string } = {}): Promise<{ items: ShiftItem[] }> => {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    const res = await apiFetch<ShiftItem[] | { items: ShiftItem[] }>(`/shifts?${qs}`);
    return Array.isArray(res) ? { items: res } : res;
  },
  create: (data: Record<string, unknown>) => apiFetch<ShiftItem>('/shifts', { method: 'POST', body: data }),
  importCsv: (csv: string, dryRun = false) =>
    apiFetch<{
      total?: number;
      created?: number;
      preview?: Array<{ line: number; employeeNumber: string; date: string; startTime: string; endTime: string; breakMinutes: number }>;
    }>(`/shifts/import?dryRun=${dryRun}`, { method: 'POST', body: csv, isText: true }),
  update: (id: string, data: Record<string, unknown>) => apiFetch<ShiftItem>(`/shifts/${id}`, { method: 'PATCH', body: data }),
  delete: (id: string) => apiFetch(`/shifts/${id}`, { method: 'DELETE' }),
  listSwaps: async (params: { status?: string; scope?: 'mine' | 'open' | 'managed' } = {}): Promise<{ items: ShiftSwap[] }> => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.scope) qs.set('scope', params.scope);
    const res = await apiFetch<ShiftSwap[] | { items: ShiftSwap[] }>(`/shifts/swaps?${qs}`);
    return Array.isArray(res) ? { items: res } : res;
  },
  decideSwap: (id: string, status: 'approved' | 'rejected', managerComment?: string) =>
    apiFetch(`/shifts/swaps/${id}/decide`, { method: 'POST', body: { status, managerComment } }),
};

export const ApiAbsences = {
  list: (params: { status?: string; type?: string; storeId?: string; page?: number; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.type) qs.set('type', params.type);
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return apiFetch<{ items: AbsenceItem[]; total?: number; page?: number; limit?: number }>(`/absences?${qs}`);
  },
  updateStatus: (id: string, status: string, managerNote?: string) =>
    apiFetch(`/absences/${id}/status`, { method: 'PATCH', body: { status, managerNote } }),
};

export const ApiEmergency = {
  list: (params: { storeId?: string; category?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.storeId) qs.set('storeId', params.storeId);
    if (params.category) qs.set('category', params.category);
    return apiFetch<{ items: EmergencyContact[] }>(`/emergency-contacts?${qs}`);
  },
  create: (data: Record<string, unknown>) => apiFetch<EmergencyContact>('/emergency-contacts', { method: 'POST', body: data }),
  update: (id: string, data: Record<string, unknown>) => apiFetch<EmergencyContact>(`/emergency-contacts/${id}`, { method: 'PATCH', body: data }),
  delete: (id: string) => apiFetch(`/emergency-contacts/${id}`, { method: 'DELETE' }),
};

export const ApiMedia = {
  getUploadUrl: (mimeType: string, sizeBytes: number) =>
    apiFetch<{ type: 'image' | 'video' | 'pdf'; storagePath: string; uploadUrl: string }>('/media/upload-url', {
      method: 'POST',
      body: { mimeType, sizeBytes },
    }),

  uploadToStorage: (signedUrl: string, file: File, onProgress?: (ratio: number) => void): Promise<void> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', signedUrl);
      xhr.setRequestHeader('Content-Type', file.type);
      if (onProgress) {
        xhr.upload.addEventListener('progress', (e) => {
          if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
        });
      }
      xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload HTTP ${xhr.status}`)));
      xhr.onerror = () => reject(new Error('Erreur réseau pendant le téléversement.'));
      xhr.send(file);
    }),
};

export const ApiAudit = {
  list: (params: { cursor?: string; limit?: number; action?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.action) qs.set('action', params.action);
    return apiFetch<{ items: AuditLog[]; nextCursor?: string | null }>(`/audit-logs?${qs}`);
  },
};
