import { parse } from 'csv-parse/sync';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { mondayOf } from '../utils/week';
import type { AuthContext } from '../types/roles';
import { audit } from './audit.service';
import { notifyShiftsImported } from './push.service';

const MAX_ROWS = 500;
const canonical = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_');
const aliases: Record<string, string[]> = {
  matricule: ['matricule', 'employee_number', 'id_employe'], date: ['date'],
  debut: ['debut', 'heure_debut', 'start', 'start_time'], fin: ['fin', 'heure_fin', 'end', 'end_time'],
  pause_minutes: ['pause_minutes', 'pause', 'break_minutes'], poste: ['poste', 'role', 'role_label'], notes: ['notes', 'consignes'],
};
const headerMap = new Map(Object.entries(aliases).flatMap(([key, values]) => values.map((v) => [v, key] as const)));

type Prepared = {
  line: number; employeeNumber: string; userId: string; storeId: string; departmentId: string | null;
  date: string; startTime: string; endTime: string; breakMinutes: number; roleLabel?: string; notes?: string;
};
type RowError = { line: number; employeeNumber: string; field: string; message: string };

export async function importShiftCsv(auth: AuthContext, csv: string, dryRun: boolean) {
  if (!['hr_admin', 'store_manager'].includes(auth.role)) throw new AppError(403, 'FORBIDDEN', 'Import réservé aux RH et managers.');
  let records: Array<{ record: Record<string, string>; info: { lines: number } }>;
  try {
    records = parse(csv, { columns: (headers: string[]) => headers.map((h) => headerMap.get(canonical(h)) ?? canonical(h)), bom: true, skip_empty_lines: true, trim: true, delimiter: [',', ';', '\t'], info: true });
  } catch (error) { throw new AppError(400, 'INVALID_CSV', `Fichier CSV illisible : ${(error as Error).message}`); }
  if (!records.length) throw new AppError(400, 'EMPTY_CSV', 'Le fichier ne contient aucune ligne.');
  if (records.length > MAX_ROWS) throw new AppError(400, 'TOO_MANY_ROWS', `Maximum ${MAX_ROWS} lignes par import.`);
  const headers = Object.keys(records[0].record);
  const missing = ['matricule', 'date', 'debut', 'fin'].filter((field) => !headers.includes(field));
  if (missing.length) throw new AppError(400, 'MISSING_COLUMNS', `Colonnes obligatoires absentes : ${missing.join(', ')}.`);

  const companyId = auth.companyId!;
  const numbers = [...new Set(records.map(({ record }) => (record.matricule ?? '').trim()).filter(Boolean))];
  if (!numbers.length) throw new AppError(400, 'MISSING_EMPLOYEE_NUMBERS', 'Aucun matricule renseigné dans le fichier.');
  const { data: users, error: usersError } = await supabaseAdmin.from('users')
    .select('id, employee_number, store_id, department_id, status').eq('company_id', companyId).in('employee_number', numbers);
  if (usersError) throw new AppError(500, 'INTERNAL', 'Impossible de charger les collaborateurs.');
  const userByNumber = new Map((users ?? []).map((user: any) => [user.employee_number.toLowerCase(), user]));

  const errors: RowError[] = [];
  const rows: Prepared[] = [];
  const seenRows = new Set<string>();
  for (const { record, info } of records) {
    const cell = (key: string) => (record[key] ?? '').trim();
    const employeeNumber = cell('matricule');
    const fail = (field: string, message: string) => errors.push({ line: info.lines, employeeNumber, field, message });
    const user: any = userByNumber.get(employeeNumber.toLowerCase());
    if (!employeeNumber || !user) { fail('matricule', 'Matricule inconnu dans cette entreprise.'); continue; }
    if (user.status !== 'active') fail('matricule', 'Le compte du salarié n’est pas actif.');
    if (!user.store_id) fail('matricule', 'Le salarié doit être affecté à un magasin.');
    if (auth.role === 'store_manager' && (user.store_id !== auth.storeId || (auth.departmentId && user.department_id !== auth.departmentId))) {
      fail('matricule', 'Ce salarié est hors de votre périmètre magasin/rayon.');
    }
    const date = cell('date');
    const startTime = cell('debut');
    const endTime = cell('fin');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) fail('date', 'Date invalide ; utilisez AAAA-MM-JJ.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) fail('debut', 'Heure invalide ; utilisez HH:MM.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) fail('fin', 'Heure invalide ; utilisez HH:MM.');
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) && /^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) && startTime >= endTime) fail('fin', 'L’heure de fin doit être après l’heure de début (shift de nuit non pris en charge).');
    const pauseRaw = cell('pause_minutes');
    const breakMinutes = pauseRaw ? Number(pauseRaw) : 0;
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 480) fail('pause_minutes', 'La pause doit être un entier entre 0 et 480.');
    if (cell('poste').length > 100) fail('poste', 'Maximum 100 caractères.');
    if (cell('notes').length > 1000) fail('notes', 'Maximum 1 000 caractères.');
    const duplicateKey = `${user.id}|${date}`;
    if (seenRows.has(`${duplicateKey}|${startTime}|${endTime}`)) fail('matricule', 'Ligne en double dans le fichier.');
    seenRows.add(`${duplicateKey}|${startTime}|${endTime}`);
    if (errors.some((e) => e.line === info.lines)) continue;
    rows.push({ line: info.lines, employeeNumber, userId: user.id, storeId: user.store_id, departmentId: user.department_id ?? null,
      date, startTime, endTime, breakMinutes, roleLabel: cell('poste') || undefined, notes: cell('notes') || undefined });
  }

  // Détecte les chevauchements dans le CSV avant tout changement en base.
  const sorted = [...rows].sort((a, b) => a.userId.localeCompare(b.userId) || a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], next = sorted[i];
    if (prev.userId === next.userId && prev.date === next.date && prev.startTime < next.endTime && prev.endTime > next.startTime) {
      errors.push({ line: next.line, employeeNumber: next.employeeNumber, field: 'horaire', message: `Chevauchement avec une autre ligne du fichier (ligne ${prev.line}).` });
    }
  }
  if (rows.length) {
    const minDate = rows.reduce((a, r) => a < r.date ? a : r.date, rows[0].date);
    const maxDate = rows.reduce((a, r) => a > r.date ? a : r.date, rows[0].date);
    const { data: existing, error } = await supabaseAdmin.from('shifts').select('user_id,date,start_time,end_time')
      .eq('company_id', companyId).gte('date', minDate).lte('date', maxDate).in('user_id', [...new Set(rows.map((r) => r.userId))]);
    if (error) throw new AppError(500, 'INTERNAL', 'Impossible de vérifier les conflits de planning.');
    for (const row of rows) {
      const overlap = (existing ?? []).find((shift: any) => shift.user_id === row.userId && shift.date === row.date && row.startTime < shift.end_time && row.endTime > shift.start_time);
      if (overlap) errors.push({ line: row.line, employeeNumber: row.employeeNumber, field: 'horaire', message: 'Ce salarié a déjà un shift qui chevauche ces horaires.' });
    }
  }
  if (errors.length) throw new AppError(400, 'SHIFT_IMPORT_INVALID', 'Le fichier contient des erreurs ; aucun shift n’a été importé.', { errors: errors.slice(0, 100) });
  if (dryRun) return { dryRun: true, total: rows.length, preview: rows.slice(0, 10).map(({ line, employeeNumber, date, startTime, endTime, breakMinutes, roleLabel }) => ({ line, employeeNumber, date, startTime, endTime, breakMinutes, roleLabel })) };

  // Une seule instruction SQL : si une contrainte (ex. chevauchement) échoue,
  // Postgres annule tout le lot au lieu de laisser un import partiel.
  const { data: inserted, error: insertError } = await supabaseAdmin.from('shifts').insert(rows.map((row) => ({
    company_id: companyId, user_id: row.userId, store_id: row.storeId, department_id: row.departmentId,
    date: row.date, start_time: row.startTime, end_time: row.endTime, break_minutes: row.breakMinutes,
    role_label: row.roleLabel || null, notes: row.notes || null, is_modified: false,
  }))).select('id');
  if (insertError || !inserted) {
    console.error('Erreur import atomique des shifts:', insertError);
    if (insertError?.code === '23P01') throw new AppError(409, 'SHIFT_OVERLAP', 'Un shift chevauche un créneau existant ; aucun shift du fichier n’a été importé. Relancez la vérification.');
    throw new AppError(500, 'INTERNAL', 'Impossible d’importer le fichier ; aucun shift n’a été créé.');
  }
  const ids = inserted.map((row: any) => row.id as string);
  await audit({ companyId, actor: auth, action: 'shift.created', targetType: 'shift', targetId: ids[0], metadata: { imported: ids.length, ids } });
  void notifyShiftsImported({
    companyId,
    userIds: rows.map((r) => r.userId),
    weekStart: mondayOf(rows[0].date),
  });
  return { dryRun: false, created: ids.length };
}
