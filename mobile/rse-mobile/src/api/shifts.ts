import { api } from './client';

export interface Shift {
  id: string;
  userId: string;
  storeId: string;
  departmentId: string | null;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  roleLabel: string | null;
  notes: string | null;
  isModified: boolean;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    employeeNumber: string;
  } | null;
  storeName: string | null;
  deptName: string | null;
}

export interface ShiftSwap {
  id: string;
  status: 'pending_peer' | 'pending_manager' | 'approved' | 'rejected' | 'cancelled';
  reason: string | null;
  managerComment: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  requester: { id: string; name: string; employeeNumber: string } | null;
  targetUser: { id: string; name: string; employeeNumber: string } | null;
  requesterShift: {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    roleLabel: string | null;
  } | null;
  targetShift: {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    roleLabel: string | null;
  } | null;
  manager: { id: string; name: string } | null;
}

export function listShifts(params: { startDate?: string; endDate?: string; userId?: string }) {
  const q: string[] = [];
  if (params.startDate) q.push(`startDate=${params.startDate}`);
  if (params.endDate) q.push(`endDate=${params.endDate}`);
  if (params.userId) q.push(`userId=${params.userId}`);
  return api<Shift[]>(`/shifts?${q.join('&')}`);
}

export function acknowledgeShift(shiftId: string) {
  return api<{ ok: boolean }>(`/shifts/${shiftId}/acknowledge`, { method: 'POST' });
}

export function listShiftSwaps(scope: 'mine' | 'open' | 'managed' = 'mine') {
  return api<ShiftSwap[]>(`/shifts/swaps?scope=${scope}`);
}

export function createShiftSwap(body: {
  requesterShiftId: string;
  targetUserId?: string | null;
  targetShiftId?: string | null;
  reason?: string;
}) {
  return api<ShiftSwap>('/shifts/swaps', { method: 'POST', body });
}

export function peerRespondSwap(swapId: string, accept: boolean, counterShiftId?: string) {
  return api<ShiftSwap>(`/shifts/swaps/${swapId}/peer-respond`, {
    method: 'POST',
    body: { accept, counterShiftId },
  });
}

export function decideShiftSwap(swapId: string, status: 'approved' | 'rejected', managerComment?: string) {
  return api<ShiftSwap>(`/shifts/swaps/${swapId}/decide`, {
    method: 'POST',
    body: { status, ...(managerComment?.trim() ? { managerComment: managerComment.trim() } : {}) },
  });
}
