/** Semaines du lundi au dimanche, en heure LOCALE du téléphone (la semaine "en cours" dépend du fuseau de l'employé). */
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const pad = (n: number) => String(n).padStart(2, '0');
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function mondayOf(d: Date | string): string {
  const x = typeof d === 'string' ? fromIso(d) : new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return toIso(x);
}

export const currentMonday = () => mondayOf(new Date());

export function addWeeks(iso: string, n: number): string {
  const d = fromIso(iso);
  d.setDate(d.getDate() + 7 * n);
  return toIso(d);
}

/** "26 oct. – 1 nov." */
export function formatWeek(iso: string): string {
  const a = fromIso(iso);
  const b = fromIso(iso);
  b.setDate(b.getDate() + 6);
  return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}
