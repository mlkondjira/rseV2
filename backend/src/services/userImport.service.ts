import { parse } from 'csv-parse/sync';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { generateTempPassword, hashPassword } from '../utils/password';
import { importRowSchema } from '../validators/user.validator';
import type { ImportQuery } from '../validators/user.validator';
import type { AuthContext } from '../types/roles';
import { audit } from './audit.service';

const MAX_ROWS = 500;
const CHUNK = 100;
const MAX_REPORTED_ERRORS = 100;

// --- Normalisation des en-têtes : "Prénom", "prenom", "first_name" => prenom ---------
const strip = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_');

const HEADER_ALIASES: Record<string, string[]> = {
  matricule: ['matricule', 'employee_number', 'id_employe'],
  prenom: ['prenom', 'first_name', 'firstname'],
  nom: ['nom', 'last_name', 'lastname', 'nom_de_famille'],
  telephone: ['telephone', 'tel', 'phone', 'portable', 'mobile'],
  poste: ['poste', 'fonction', 'job_title'],
  role: ['role'],
  code_magasin: ['code_magasin', 'magasin', 'store_code', 'store'],
  rayon: ['rayon', 'equipe', 'department'],
};
const ALIAS_TO_CANONICAL = new Map(
  Object.entries(HEADER_ALIASES).flatMap(([canonical, aliases]) => aliases.map((a) => [a, canonical] as const)),
);
const canonicalHeader = (h: string) => ALIAS_TO_CANONICAL.get(strip(h)) ?? strip(h);

/**
 * Rôles importables par CSV : employé et manager UNIQUEMENT.
 * Un Admin RH (privilège élevé) se crée individuellement, jamais en masse.
 */
function parseRole(raw: string): 'employee' | 'store_manager' | null {
  const r = strip(raw);
  if (['', 'employe', 'employee', 'salarie'].includes(r)) return 'employee';
  if (['manager', 'store_manager', 'responsable'].includes(r)) return 'store_manager';
  return null;
}

/** "77 123 45 67" => "+221771234567" si un indicatif est fourni ; "00221..." => "+221...". */
function normalizePhone(raw: string, countryCode?: string): string | undefined {
  let p = raw.replace(/[\s.\-()]/g, '');
  if (!p) return undefined;
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (!p.startsWith('+') && countryCode) p = `${countryCode}${p.replace(/^0+/, '')}`;
  return p;
}

interface RowError { line: number; employeeNumber: string; field: string; message: string }
interface Prepared {
  line: number; employeeNumber: string; firstName: string; lastName: string;
  phone: string | null; jobTitle: string | null;
  role: 'employee' | 'store_manager'; storeId: string | null; departmentId: string | null;
}

const FIELD_LABEL: Record<string, string> = {
  employeeNumber: 'matricule', firstName: 'prenom', lastName: 'nom', phone: 'telephone', jobTitle: 'poste',
};

async function findExisting(companyId: string, column: 'employee_number' | 'phone', values: string[]) {
  const found = new Set<string>();
  for (let i = 0; i < values.length; i += CHUNK) {
    const { data, error } = await supabaseAdmin
      .from('users').select(column).eq('company_id', companyId).in(column, values.slice(i, i + CHUNK));
    if (error) {
      console.error(error);
      throw new AppError(500, 'INTERNAL', 'Erreur interne.');
    }
    (data as unknown as Array<Record<string, string>>).forEach((r) => found.add(r[column]));
  }
  return found;
}

/**
 * Import en masse. Tout-ou-rien :
 *  1. tout le fichier est validé (format, magasins/rayons, doublons dans le fichier ET en base) ;
 *  2. s'il y a la moindre erreur => 422 avec le rapport ligne par ligne, RIEN n'est créé ;
 *  3. sinon => une seule insertion SQL (atomique) + mots de passe temporaires uniques.
 * `dryRun` s'arrête après l'étape 1 : l'admin RH peut corriger son fichier sans rien créer.
 */
export async function importUsers(auth: AuthContext, csv: string, opts: ImportQuery) {
  const companyId = auth.companyId!; // le tenant vient de req.auth, jamais du fichier

  // --- Lecture du CSV (séparateur , ou ; ou tabulation détecté, BOM Excel géré) ---
  let records: Array<{ record: Record<string, string>; info: { lines: number } }>;
  try {
    records = parse(csv, {
      columns: (header: string[]) => header.map(canonicalHeader),
      bom: true,
      skip_empty_lines: true,
      trim: true,
      delimiter: [',', ';', '\t'],
      info: true,
    });
  } catch (e) {
    throw new AppError(400, 'INVALID_CSV', `Fichier CSV illisible : ${(e as Error).message}`);
  }
  if (records.length === 0) throw new AppError(400, 'EMPTY_CSV', 'Le fichier ne contient aucune ligne.');
  if (records.length > MAX_ROWS) {
    throw new AppError(400, 'TOO_MANY_ROWS', `Maximum ${MAX_ROWS} lignes par import.`);
  }
  const headers = Object.keys(records[0].record);
  const missing = ['matricule', 'prenom', 'nom'].filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    throw new AppError(400, 'MISSING_COLUMNS', `Colonnes obligatoires absentes : ${missing.join(', ')}.`);
  }

  // --- Référentiel magasins / rayons de l'entreprise (2 requêtes pour tout le fichier) ---
  const [storeResult, deptResult] = await Promise.all([
    supabaseAdmin.from('stores').select('id, code').eq('company_id', companyId),
    supabaseAdmin.from('departments').select('id, name, store_id').eq('company_id', companyId),
  ]);
  if (storeResult.error || deptResult.error) {
    console.error(storeResult.error ?? deptResult.error);
    throw new AppError(500, 'INTERNAL', 'Impossible de charger les magasins et rayons. Aucun compte n’a été créé.');
  }
  const stores = storeResult.data;
  const depts = deptResult.data;
  const storeByCode = new Map<string, string>(
    (stores ?? []).map((s): [string, string] => [String(s.code).toLowerCase(), s.id as string]),
  );
  const deptByKey = new Map<string, string>(
    (depts ?? []).map((d): [string, string] => [`${d.store_id}|${String(d.name).toLowerCase()}`, d.id as string]),
  );

  // --- Validation ligne par ligne ---
  const errors: RowError[] = [];
  const rows: Prepared[] = [];
  const seenNumbers = new Set<string>();
  const seenPhones = new Set<string>();

  for (const { record, info } of records) {
    const line = info.lines;
    const cell = (k: string) => (record[k] ?? '').trim();
    const num = cell('matricule');
    const fail = (field: string, message: string) => errors.push({ line, employeeNumber: num, field, message });
    const before = errors.length;

    const parsed = importRowSchema.safeParse({
      employeeNumber: num,
      firstName: cell('prenom'),
      lastName: cell('nom'),
      phone: normalizePhone(cell('telephone'), opts.countryCode),
      jobTitle: cell('poste') || undefined,
    });
    if (!parsed.success) {
      parsed.error.issues.forEach((i) => {
        const key = String(i.path[0]);
        fail(FIELD_LABEL[key] ?? key, key === 'phone' ? 'Téléphone invalide (format +221771234567 ou précisez countryCode)' : i.message);
      });
    }

    const role = parseRole(cell('role'));
    if (!role) fail('role', "Rôle non importable (utilisez 'employe' ou 'manager' ; les Admins RH se créent un par un)");

    let storeId: string | null = null;
    let departmentId: string | null = null;
    if (cell('code_magasin')) {
      storeId = storeByCode.get(cell('code_magasin').toLowerCase()) ?? null;
      if (!storeId) fail('code_magasin', `Code magasin inconnu : ${cell('code_magasin')}`);
    }
    if (cell('rayon')) {
      if (!storeId) fail('rayon', 'Un rayon nécessite un code magasin valide');
      else {
        departmentId = deptByKey.get(`${storeId}|${cell('rayon').toLowerCase()}`) ?? null;
        if (!departmentId) fail('rayon', `Rayon inconnu dans ce magasin : ${cell('rayon')}`);
      }
    }
    if (role === 'store_manager' && !storeId && !errors.slice(before).some((e) => e.field === 'code_magasin')) {
      fail('code_magasin', 'Un manager doit être rattaché à un magasin');
    }

    // Doublons dans le fichier
    if (num) {
      if (seenNumbers.has(num)) fail('matricule', 'Matricule en double dans le fichier');
      seenNumbers.add(num);
    }
    if (parsed.success && parsed.data.phone) {
      if (seenPhones.has(parsed.data.phone)) fail('telephone', 'Téléphone en double dans le fichier');
      seenPhones.add(parsed.data.phone);
    }

    if (errors.length === before && parsed.success && role) {
      rows.push({
        line, employeeNumber: parsed.data.employeeNumber, firstName: parsed.data.firstName,
        lastName: parsed.data.lastName, phone: parsed.data.phone ?? null, jobTitle: parsed.data.jobTitle ?? null,
        role, storeId, departmentId,
      });
    }
  }

  // --- Doublons avec les comptes déjà existants (requêtes par lots) ---
  const [existingNumbers, existingPhones] = await Promise.all([
    findExisting(companyId, 'employee_number', rows.map((r) => r.employeeNumber)),
    findExisting(companyId, 'phone', rows.flatMap((r) => (r.phone ? [r.phone] : []))),
  ]);
  for (const r of rows) {
    if (existingNumbers.has(r.employeeNumber)) {
      errors.push({ line: r.line, employeeNumber: r.employeeNumber, field: 'matricule', message: 'Ce matricule existe déjà' });
    }
    if (r.phone && existingPhones.has(r.phone)) {
      errors.push({ line: r.line, employeeNumber: r.employeeNumber, field: 'telephone', message: 'Ce téléphone est déjà utilisé' });
    }
  }

  if (errors.length > 0) {
    errors.sort((a, b) => a.line - b.line);
    throw new AppError(422, 'IMPORT_VALIDATION_FAILED', 'Le fichier contient des erreurs. Aucun compte n\'a été créé.', {
      totalErrors: errors.length,
      errors: errors.slice(0, MAX_REPORTED_ERRORS),
    });
  }

  if (opts.dryRun) {
    return { dryRun: true as const, valid: true, total: rows.length, preview: rows.slice(0, 5).map((r) => ({
      employeeNumber: r.employeeNumber, firstName: r.firstName, lastName: r.lastName, role: r.role,
    })) };
  }

  // --- Création : mots de passe uniques, hachés en parallèle (pool de threads d'argon2) ---
  const prepared = await Promise.all(
    rows.map(async (r) => {
      const temporaryPassword = generateTempPassword();
      return { r, temporaryPassword, hash: await hashPassword(temporaryPassword) };
    }),
  );

  const { error } = await supabaseAdmin.from('users').insert(
    prepared.map(({ r, hash }) => ({
      company_id: companyId,
      employee_number: r.employeeNumber,
      first_name: r.firstName,
      last_name: r.lastName,
      phone: r.phone,
      job_title: r.jobTitle,
      role: r.role,
      store_id: r.storeId,
      department_id: r.departmentId,
      password_hash: hash,
      must_change_password: true,
    })),
  ); // une seule instruction SQL => atomique : tout est créé, ou rien
  if (error) {
    if (error.code === '23505') {
      throw new AppError(409, 'IMPORT_CONFLICT', "Un matricule ou un téléphone a été créé entre-temps. Relancez l'import.");
    }
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }

  await audit({
    companyId, actor: auth, action: 'users.imported',
    metadata: { count: prepared.length, managers: prepared.filter(({ r }) => r.role === 'store_manager').length },
  });

  // Seule occasion de voir ces mots de passe : à distribuer aux employés.
  return {
    dryRun: false as const,
    created: prepared.length,
    credentials: prepared.map(({ r, temporaryPassword }) => ({
      employeeNumber: r.employeeNumber, firstName: r.firstName, lastName: r.lastName, temporaryPassword,
    })),
  };
}
