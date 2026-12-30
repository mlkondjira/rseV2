import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';

/**
 * Client service_role : CONTOURNE la RLS.
 * => Toute requête métier doit filtrer explicitement par company_id (voir req.auth.companyId).
 */
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
