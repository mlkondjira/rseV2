import argon2 from 'argon2';
import { randomInt } from 'node:crypto';

// Paramètres Argon2id recommandés par l'OWASP
export const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => argon2.hash(plain, ARGON_OPTS);

/**
 * Mot de passe temporaire pour l'onboarding : format XXXX-XXXX, saisissable sur mobile.
 * Alphabet sans caractères ambigus (0/O, 1/I/L). Généré avec un CSPRNG (crypto.randomInt).
 * Il est renvoyé UNE seule fois à l'admin RH et n'est jamais stocké en clair ni journalisé.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateTempPassword(): string {
  const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${block()}-${block()}`;
}
