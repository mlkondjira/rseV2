import { File, Paths } from 'expo-file-system';
import type { Schedule } from '../api/schedules';
import type { Shift } from '../api/shifts';

export interface OfflineScheduleSnapshot {
  userId: string;
  week: string;
  cachedAt: string;
  shifts: Shift[];
  documents: Schedule[];
}

const cacheFile = new File(Paths.document, 'rse-offline-schedule.json');

export async function readOfflineSchedule(): Promise<OfflineScheduleSnapshot | null> {
  try {
    if (!cacheFile.exists) return null;
    return JSON.parse(await cacheFile.text()) as OfflineScheduleSnapshot;
  } catch {
    return null;
  }
}

export async function writeOfflineSchedule(snapshot: OfflineScheduleSnapshot): Promise<void> {
  try {
    if (!cacheFile.exists) cacheFile.create();
    await cacheFile.write(JSON.stringify(snapshot));
  } catch {
    // Une erreur de stockage ne doit pas empêcher l'accès au planning en ligne.
  }
}

export async function clearOfflineSchedule(): Promise<void> {
  try {
    if (cacheFile.exists) cacheFile.delete();
  } catch {
    // La suppression du cache reste au mieux-effort si le stockage est indisponible.
  }
}
