/** "77 123 45 67" => "+221771234567" (indicatif par défaut), "00221…" => "+221…". Renvoie null si le format est invalide. */
export function toE164(raw: string, defaultCountryCode: string): string | null {
  let p = raw.replace(/[\s.\-()]/g, '');
  if (!p) return null;
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (!p.startsWith('+')) p = `${defaultCountryCode}${p.replace(/^0+/, '')}`;
  return /^\+[1-9][0-9]{7,14}$/.test(p) ? p : null;
}

/** "+221771234567" => "+221 ••• •• 67" : affichage sans révéler le numéro complet. */
export const maskPhone = (e164: string) => `${e164.slice(0, 4)} ••• •• ${e164.slice(-2)}`;
