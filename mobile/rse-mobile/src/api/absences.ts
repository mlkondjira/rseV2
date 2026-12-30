import { api } from './client';

export type AbsenceType = 'late' | 'illness' | 'family_emergency' | 'transport' | 'other';
export type AbsenceStatus = 'pending' | 'acknowledged' | 'justified' | 'rejected';

export interface AbsenceItem {
  id: string;
  type: AbsenceType;
  status: AbsenceStatus;
  start_date: string;
  end_date: string | null;
  estimated_delay_minutes: number | null;
  reason: string | null;
  manager_note: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
  user?: {
    id: string;
    employee_number: string;
    first_name: string;
    last_name: string;
    job_title: string;
  };
  store?: {
    id: string;
    name: string;
  };
  department?: {
    id: string;
    name: string;
  };
  acknowledged_by_user?: {
    id: string;
    first_name: string;
    last_name: string;
    employee_number: string;
  };
}

export interface ReportAbsenceInput {
  type: AbsenceType;
  estimatedDelayMinutes?: number | null;
  reason?: string | null;
  startDate?: string;
}

export const reportAbsence = (body: ReportAbsenceInput) =>
  api<AbsenceItem>('/absences', { method: 'POST', body });

export const getMyAbsences = () =>
  api<{ items: AbsenceItem[]; total: number }>('/absences?limit=20');

/** Signalements en attente visibles au manager, le backend applique le périmètre magasin. */
export const getPendingTeamAbsences = () =>
  api<{ items: AbsenceItem[]; total: number }>('/absences?status=pending&limit=50');

export const updateAbsenceStatus = (id: string, status: 'acknowledged', managerNote?: string) =>
  api<AbsenceItem>(`/absences/${id}/status`, {
    method: 'PATCH',
    body: { status, ...(managerNote?.trim() ? { managerNote: managerNote.trim() } : {}) },
  });
