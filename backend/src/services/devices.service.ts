import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import type { AuthContext } from '../types/roles';

const MAX_DEVICES_PER_USER = 5;

const internal = (error: unknown): never => {
  console.error(error);
  throw new AppError(500, 'INTERNAL', 'Erreur interne.');
};

/**
 * Enregistre (ou met à jour) le jeton FCM de l'appareil courant.
 * Le jeton est UNIQUE : si ce téléphone était enregistré pour un autre employé (téléphone partagé),
 * l'upsert le réaffecte à l'utilisateur actuel — l'ancien ne reçoit donc plus ses notifications.
 */
export async function registerDevice(auth: AuthContext, input: { fcmToken: string; platform: 'android' | 'ios' }) {
  const { error } = await supabaseAdmin.from('devices').upsert(
    {
      company_id: auth.companyId!, user_id: auth.userId, fcm_token: input.fcmToken,
      platform: input.platform, last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'fcm_token' },
  );
  if (error) internal(error);

  // Les jetons tournent : on ne garde que les plus récents (évite d'accumuler des appareils morts)
  const { data: stale } = await supabaseAdmin
    .from('devices').select('id').eq('user_id', auth.userId).eq('company_id', auth.companyId!)
    .order('last_seen_at', { ascending: false }).range(MAX_DEVICES_PER_USER, 100);
  if (stale && stale.length > 0) {
    await supabaseAdmin.from('devices').delete().in('id', stale.map((d) => d.id));
  }
}

/** Désinscription à la déconnexion : on ne supprime QUE le jeton de l'utilisateur authentifié. */
export async function unregisterDevice(auth: AuthContext, fcmToken: string) {
  const { error } = await supabaseAdmin
    .from('devices').delete().eq('fcm_token', fcmToken).eq('user_id', auth.userId).eq('company_id', auth.companyId!);
  if (error) internal(error);
}
