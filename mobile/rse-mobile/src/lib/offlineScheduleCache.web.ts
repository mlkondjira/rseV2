import type { Schedule } from '../api/schedules';
import type { Shift } from '../api/shifts';

export interface OfflineScheduleSnapshot {
  userId: string;
  week: string;
  cachedAt: string;
  shifts: Shift[];
  documents: Schedule[];
}

const CACHE_KEY = 'rse.offlineSchedule';

export async function readOfflineSchedule(): Promise<OfflineScheduleSnapshot | null> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(CACHE_KEY) : null;
    return raw ? (JSON.parse(raw) as OfflineScheduleSnapshot) : null;
  } catch {
    return null;
  }
}

export async function writeOfflineSchedule(snapshot: OfflineScheduleSnapshot): Promise<void> {
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Une erreur de stockage ne doit pas empêcher l'accès au planning en ligne.
  }
}

export async function clearOfflineSchedule(): Promise<void> {
  try {
    if (typeof window !== 'undefined') window.localStorage?.removeItem(CACHE_KEY);
  } catch {
    // La suppression du cache reste au mieux-effort si le stockage est indisponible.
  }
}
