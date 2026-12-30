import type { Department, Employee } from '../types';
import { csvCell, getMondayIso } from './format';

const DAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const SKIP_KEYWORDS = new Set(['', '-', 'REPOS', 'CONGE', 'CONGES', 'OFF', 'FERIE', 'ABS', 'ABSENT']);

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Génère un fichier CSV en matrice hebdomadaire (1 ligne par collaborateur, 7 colonnes Lundi -> Dimanche),
 * prêt à être édité dans Excel / LibreOffice puis réimporté tel quel.
 */
export function buildWeeklyMatrixCsv(
  selectedDate: string,
  employees: Employee[],
  departments: Department[],
): { csv: string; mondayIso: string } {
  const mondayIso = getMondayIso(selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date());
  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const dayHeaders = DAY_NAMES.map((name, idx) => `${name} ${addDaysIso(mondayIso, idx)}`);

  const headerRow = ['matricule', 'rayon', 'collaborateur', ...dayHeaders].map(csvCell).join(';');
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const sourceList = activeEmployees.length > 0 ? activeEmployees : [
    {
      id: 'sample-1',
      employeeNumber: 'E001',
      firstName: 'Awa',
      lastName: 'Ndiaye',
      role: 'employee',
      status: 'active',
      storeId: null,
      departmentId: null,
    } as Employee,
  ];

  const rows = sourceList.map((emp, idx) => {
    const deptName = emp.departmentId ? (deptMap.get(emp.departmentId) ?? '') : '';
    const fullName = `${emp.firstName} ${emp.lastName}`.trim();
    const sampleCells = DAY_NAMES.map((_, dayIdx) => {
      if (idx === 0 && dayIdx === 5) return 'REPOS';
      return dayIdx < 5 ? '08H-16H' : idx === 0 ? 'REPOS' : '09H-17H';
    });
    return [emp.employeeNumber, deptName, fullName, ...sampleCells].map(csvCell).join(';');
  });

  return {
    mondayIso,
    csv: `\uFEFF${[headerRow, ...rows].join('\n')}`,
  };
}

function splitCsvLines(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const firstLine = cleaned.split(/\r?\n/)[0] ?? '';
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const delimiter = tabCount > semiCount && tabCount > commaCount ? '\t' : semiCount >= commaCount ? ';' : ',';

  return cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cells: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current.trim());
      return cells;
    });
}

function normalizeTimeToken(token: string): string | null {
  const t = token.trim().toUpperCase().replace(/\s+/g, '');
  // Formats supportés : 08H, 8H, 08H30, 08:00, 8:00
  const m = t.match(/^(\d{1,2})[H:](\d{2})?$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2] ?? '0');
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function parseRangeCell(cell: string): { startTime: string; endTime: string } | { skip: true } | { error: string } {
  const normalized = cell
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

  if (SKIP_KEYWORDS.has(normalized)) return { skip: true };

  const parts = normalized.split(/\s*[-–/]\s*/);
  if (parts.length !== 2) {
    return { error: `Format horaire invalide "${cell}" (ex : 08H-16H, 06H30-13H ou REPOS).` };
  }

  const startTime = normalizeTimeToken(parts[0]);
  let endTime = normalizeTimeToken(parts[1]);
  if (!startTime || !endTime) {
    return { error: `Heure invalide dans "${cell}" (ex : 08H-16H ou 08:00-16:00).` };
  }

  // Cas fréquent en magasin : 17H-00H => fin de journée 23:59
  if (endTime === '00:00' && startTime > '00:00') {
    endTime = '23:59';
  }

  return { startTime, endTime };
}

/**
 * Si le CSV est au format matrice hebdomadaire (colonnes contenant YYYY-MM-DD),
 * le convertit automatiquement au format plat attendu par POST /shifts/import.
 * Sinon, renvoie le CSV brut tel quel.
 */
export function normalizeShiftCsv(rawCsv: string): { csv: string; isMatrix: boolean; warnings: string[] } {
  const rows = splitCsvLines(rawCsv);
  if (rows.length < 2) return { csv: rawCsv, isMatrix: false, warnings: [] };

  const headers = rows[0];
  const dateColumns: Array<{ index: number; date: string }> = [];

  headers.forEach((h, index) => {
    const match = h.match(/(\d{4}-\d{2}-\d{2})/);
    if (match) dateColumns.push({ index, date: match[1] });
  });

  if (dateColumns.length === 0) {
    return { csv: rawCsv, isMatrix: false, warnings: [] };
  }

  const matriculeIdx = headers.findIndex((h) => /matricule|employee/i.test(h));
  const rayonIdx = headers.findIndex((h) => /rayon|poste|role/i.test(h));
  if (matriculeIdx === -1) {
    return { csv: rawCsv, isMatrix: false, warnings: ['Colonne "matricule" introuvable dans la grille semaine.'] };
  }

  const outLines = ['matricule;date;debut;fin;pause_minutes;poste;notes'];
  const warnings: string[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const matricule = (row[matriculeIdx] ?? '').trim();
    if (!matricule) continue;
    const poste = rayonIdx >= 0 ? (row[rayonIdx] ?? '').trim() : '';

    for (const col of dateColumns) {
      const cell = (row[col.index] ?? '').trim();
      const parsed = parseRangeCell(cell);
      if ('skip' in parsed) continue;
      if ('error' in parsed) {
        warnings.push(`Ligne ${r + 1} (${matricule}, ${col.date}) : ${parsed.error}`);
        continue;
      }
      outLines.push([matricule, col.date, parsed.startTime, parsed.endTime, '0', poste, ''].map(csvCell).join(';'));
    }
  }

  return {
    csv: outLines.join('\n'),
    isMatrix: true,
    warnings,
  };
}
