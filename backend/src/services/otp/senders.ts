import { env } from '../../config/env';

export type OtpChannel = 'whatsapp' | 'sms';
const TIMEOUT_MS = 8000;

/** Canaux réellement configurés sur ce serveur. */
export function availableChannels(): OtpChannel[] {
  const channels: OtpChannel[] = [];
  if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_OTP_TEMPLATE) channels.push('whatsapp');
  const twilioReady = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID);
  if ((env.SMS_PROVIDER === 'twilio' && twilioReady) || (env.SMS_PROVIDER === 'console' && env.NODE_ENV !== 'production')) {
    channels.push('sms');
  }
  return channels;
}

/**
 * WhatsApp Cloud API : modèle de catégorie "Authentication" (obligatoire pour un code de connexion :
 * facturé au tarif Authentication, bouton "Copier le code"). Le code est passé dans le corps ET dans le bouton.
 */
async function sendWhatsApp(phone: string, code: string): Promise<void> {
  const res = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: env.WHATSAPP_OTP_TEMPLATE,
        language: { code: env.WHATSAPP_OTP_LANG },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`WhatsApp HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
  // NB : un 200 signifie "accepté", pas "délivré" (numéro sans WhatsApp, etc.). D'où le bouton "Recevoir par SMS" dans l'app.
}

async function sendSms(phone: string, code: string): Promise<void> {
  const text = `Votre code de connexion : ${code}. Valable 5 minutes. Ne le communiquez à personne.`;

  if (env.SMS_PROVIDER === 'console') {
    if (env.NODE_ENV === 'production') throw new Error("Le fournisseur SMS 'console' est interdit en production");
    console.info(`[OTP DEV] ${phone} -> ${code}`); // jamais en production
    return;
  }

  const params = new URLSearchParams({ To: phone, Body: text });
  if (env.TWILIO_MESSAGING_SERVICE_SID) params.set('MessagingServiceSid', env.TWILIO_MESSAGING_SERVICE_SID);
  else params.set('From', env.TWILIO_FROM!);

  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`SMS HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
}

export const sendOtp = (channel: OtpChannel, phone: string, code: string) =>
  channel === 'whatsapp' ? sendWhatsApp(phone, code) : sendSms(phone, code);
