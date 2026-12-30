import { z } from 'zod';

// Validation stricte des variables d'environnement au démarrage (fail fast).
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  CORS_ORIGINS: z.string().optional(), // origines web séparées par des virgules
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20), // JAMAIS exposé au mobile
  // Secret JWT de Supabase : permet à la RLS de lire auth.jwt() / sub
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().default('rse-api'),
  // Compte de service Firebase (JSON encodé en base64). Optionnel : sans lui, aucune notification push n'est envoyée.
  FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().optional(),

  // --- Connexion par téléphone (OTP). Sans OTP_PEPPER ou sans canal configuré : les routes OTP répondent 503. ---
  OTP_PEPPER: z.string().min(32).optional(),                    // secret pour hacher les codes (openssl rand -hex 32)
  OTP_DEFAULT_CHANNEL: z.enum(['whatsapp', 'sms']).optional(),  // défaut : WhatsApp s'il est configuré, sinon SMS
  OTP_DAILY_CAP_PER_COMPANY: z.coerce.number().int().positive().default(3000), // plafond d'envois/jour/entreprise (coût, fraude)
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),                 // jeton permanent (utilisateur système Meta)
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_OTP_TEMPLATE: z.string().optional(),                 // nom du modèle "Authentication" approuvé par Meta
  WHATSAPP_OTP_LANG: z.string().default('fr'),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  SMS_PROVIDER: z.enum(['twilio', 'console']).optional(),       // 'console' = développement uniquement (affiche le code)
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),
  TWILIO_MESSAGING_SERVICE_SID: z.string().optional(),
  // TTL long acceptable : chaque requête revérifie le compte en base (révocation instantanée).
  // À remplacer par access court + refresh token si vous voulez durcir davantage.
  ACCESS_TOKEN_TTL: z.string().default('7d'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Configuration serveur invalide :', parsed.error.flatten().fieldErrors);
  throw new Error('Variables d’environnement serveur manquantes ou invalides. Consultez backend/.env.example.');
}

if (parsed.data.NODE_ENV === 'production' && !parsed.data.CORS_ORIGINS?.trim()) {
  throw new Error('CORS_ORIGINS doit contenir les origines web autorisées en production.');
}

export const env = parsed.data;
