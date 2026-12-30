/** Semaines ISO (lundi → dimanche), calculées en UTC : une date "AAAA-MM-JJ" désigne le même jour partout. */
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);

export const isMonday = (iso: string) => parse(iso).getUTCDay() === 1;

export function mondayOf(iso: string): string {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
