import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { signAccessToken } from '../utils/jwt';
import { hashPassword } from '../utils/password';
import { audit } from './audit.service';
import { availableChannels, OtpChannel, sendOtp } from './otp/senders';
import type { OtpRequestInput, OtpVerifyInput } from '../validators/otp.validator';

const CODE_TTL_SEC = 300;       // le code vit 5 minutes
const RESEND_AFTER_SEC = 30;    // délai minimal entre deux envois
const MAX_SENDS_PER_10_MIN = 3; // par employé

const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0'); // CSPRNG, 6 chiffres
/** HMAC avec secret serveur : une fuite de la base ne permet pas de retrouver les codes (1 million de possibilités seulement). */
const hashCode = (userId: string, code: string) =>
  createHmac('sha256', env.OTP_PEPPER!).update(`${userId}:${code}`).digest('hex');
const mask = (phone: string) => `${phone.slice(0, 4)}****${phone.slice(-2)}`; // jamais de numéro complet dans les logs

function assertConfigured(): OtpChannel[] {
  const channels = availableChannels();
  if (!env.OTP_PEPPER || channels.length === 0) {
    throw new AppError(503, 'OTP_DISABLED', "La connexion par téléphone n'est pas disponible.");
  }
  return channels;
}

async function findUser(companyCode: string, phone: string) {
  const { data: company } = await supabaseAdmin
    .from('companies').select('id, status').eq('code', companyCode).maybeSingle();
  if (!company) return null;
  const { data: user } = await supabaseAdmin
    .from('users')
    .select('id, company_id, store_id, department_id, first_name, last_name, role, status, must_change_password, token_version')
    .eq('company_id', company.id).eq('phone', phone).maybeSingle();
  return user ? { company, user } : null;
}

/** Envoie sur le canal choisi ; si WhatsApp échoue tout de suite et que le canal n'a pas été imposé, bascule sur SMS. */
async function deliver(channel: OtpChannel, allowFallback: boolean, phone: string, code: string) {
  try {
    await sendOtp(channel, phone, code);
  } catch (e) {
    console.error('OTP_SEND_FAILED', { channel, phone: mask(phone), error: (e as Error).message });
    if (allowFallback && channel === 'whatsapp' && availableChannels().includes('sms')) {
      try { await sendOtp('sms', phone, code); }
      catch (e2) { console.error('OTP_SEND_FAILED', { channel: 'sms', phone: mask(phone), error: (e2 as Error).message }); }
    }
  }
}

/**
 * Demande de code. La réponse est IDENTIQUE que le numéro existe ou non (pas d'énumération des employés),
 * et l'envoi se fait en arrière-plan (pas d'écart de temps révélateur). Seuls les numéros d'employés actifs
 * reçoivent un message : un attaquant ne peut pas nous faire payer des SMS vers des numéros quelconques.
 */
export async function requestOtp(input: OtpRequestInput) {
  const channels = assertConfigured();
  if (input.channel && !channels.includes(input.channel)) {
    throw new AppError(400, 'CHANNEL_UNAVAILABLE', "Ce moyen d'envoi n'est pas disponible.");
  }
  const channel: OtpChannel = input.channel
    ?? (env.OTP_DEFAULT_CHANNEL && channels.includes(env.OTP_DEFAULT_CHANNEL) ? env.OTP_DEFAULT_CHANNEL : channels[0]);
  const response = { sent: true, channel, resendAfterSec: RESEND_AFTER_SEC, expiresInSec: CODE_TTL_SEC };

  const found = await findUser(input.companyCode, input.phone);
  if (!found || found.user.status !== 'active' || found.company.status !== 'active') return response;
  const { company, user } = found;

  // Quotas silencieux (la réponse reste identique) : anti-spam, anti-fraude au SMS, maîtrise des coûts
  const { data: recent } = await supabaseAdmin
    .from('otp_codes').select('created_at').eq('user_id', user.id)
    .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString())
    .order('created_at', { ascending: false }).limit(MAX_SENDS_PER_10_MIN);
  if ((recent?.length ?? 0) >= MAX_SENDS_PER_10_MIN) return response;
  if (recent?.[0] && Date.now() - new Date(recent[0].created_at).getTime() < RESEND_AFTER_SEC * 1000) return response;

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { count: sentToday } = await supabaseAdmin
    .from('otp_codes').select('id', { count: 'exact', head: true })
    .eq('company_id', company.id).gte('created_at', startOfDay.toISOString());
  if ((sentToday ?? 0) >= env.OTP_DAILY_CAP_PER_COMPANY) {
    console.error('OTP_DAILY_CAP_REACHED', { companyId: company.id }); // à surveiller : attaque ou usage anormal
    return response;
  }

  // Un seul code valide à la fois : le précédent est invalidé
  await supabaseAdmin.from('otp_codes').update({ consumed_at: new Date().toISOString() })
    .eq('user_id', user.id).is('consumed_at', null);

  const code = generateCode();
  const { error } = await supabaseAdmin.from('otp_codes').insert({
    company_id: company.id, user_id: user.id, channel,
    code_hash: hashCode(user.id, code), expires_at: new Date(Date.now() + CODE_TTL_SEC * 1000).toISOString(),
  });
  if (error) {
    console.error(error);
    return response; // même réponse : on ne révèle rien
  }

  void deliver(channel, !input.channel, input.phone, code); // en arrière-plan
  return response;
}

/** Vérifie le code (atomique en SQL) puis ouvre la session, exactement comme la connexion par mot de passe. */
export async function verifyOtp(input: OtpVerifyInput) {
  assertConfigured();
  const found = await findUser(input.companyCode, input.phone);
  const user = found?.user;

  // Compte inconnu ou inactif : même appel SQL factice => même temps de réponse, même message
  const { data: result } = await supabaseAdmin.rpc('otp_verify', {
    p_user: user?.status === 'active' ? user.id : randomUUID(),
    p_code_hash: hashCode(user?.id ?? randomUUID(), input.code),
  });

  if (!found || !user || user.status !== 'active' || result !== 'ok') {
    if (found && user && user.status === 'active' && (result === 'invalid' || result === 'locked')) {
      await audit({ companyId: found.company.id, actor: null, action: 'auth.otp_failed', targetType: 'user', targetId: user.id, metadata: { result } });
    }
    if (result === 'locked') {
      throw new AppError(429, 'AUTH_OTP_LOCKED', 'Trop d’essais. Demandez un nouveau code.');
    }
    throw new AppError(401, 'AUTH_OTP_INVALID', 'Code incorrect ou expiré.');
  }
  if (found.company.status !== 'active') {
    throw new AppError(403, 'COMPANY_SUSPENDED', "L'accès de votre entreprise est suspendu.");
  }

  // Un employé qui se connecte par téléphone n'a pas besoin de son mot de passe temporaire : on l'invalide
  // (sinon il resterait connu des RH) et on lève l'obligation de le changer. Le mot de passe se redéfinit via les RH.
  const patch: Record<string, unknown> = { last_login_at: new Date().toISOString() };
  if (user.must_change_password) {
    patch.password_hash = await hashPassword(randomBytes(32).toString('hex'));
    patch.must_change_password = false;
  }
  const { data: updated, error } = await supabaseAdmin
    .from('users').update(patch).eq('id', user.id)
    .select('id, company_id, role, token_version').single(); // token_version relu : le trigger SQL a pu l'incrémenter
  if (error || !updated) throw new AppError(500, 'INTERNAL', 'Erreur interne.');

  return {
    accessToken: signAccessToken(updated),
    mustChangePassword: false,
    user: {
      id: user.id, firstName: user.first_name, lastName: user.last_name, role: user.role,
      companyId: user.company_id, storeId: user.store_id, departmentId: user.department_id,
    },
  };
}
