import { api } from './client';

export interface ScheduleFile {
  url: string | null;      // URL signée temporaire (1 h)
  mimeType: string;
  sizeBytes: number;
}

export interface Schedule {
  id: string;
  weekStart: string;       // le lundi, AAAA-MM-JJ
  storeId: string;
  departmentId: string | null;
  storeName: string | null;
  teamName: string | null; // null = planning de tout le magasin
  title: string | null;
  notes: string | null;
  status: 'draft' | 'published';
  publishedAt: string | null;
  updatedAt: string;
  file: ScheduleFile | null;
}

export interface UploadedFile { storagePath: string; mimeType: string; sizeBytes: number }

export const listSchedules = (week: string) => api<{ week: string; items: Schedule[] }>(`/schedules?week=${week}`);

export const createSchedule = (body: {
  weekStart: string; storeId?: string; departmentId?: string; title?: string; notes?: string; file?: UploadedFile; publish: boolean;
}) => api<Schedule>('/schedules', { method: 'POST', body });

export const updateSchedule = (id: string, body: {
  title?: string | null; notes?: string | null; file?: UploadedFile | null; status?: 'draft' | 'published';
}) => api<Schedule>(`/schedules/${id}`, { method: 'PATCH', body });

export const deleteSchedule = (id: string) => api<null>(`/schedules/${id}`, { method: 'DELETE' });
