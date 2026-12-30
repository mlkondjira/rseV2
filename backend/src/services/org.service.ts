import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import type { AuthContext } from '../types/roles';

/**
 * Magasins et rayons proposés à l'écran de publication.
 *  - Admin RH : toute l'entreprise · Manager : uniquement son magasin et ses rayons.
 * (Non paginé : limité à 1000 lignes, suffisant pour le MVP.)
 */
export async function getOrg(auth: AuthContext) {
  const companyId = auth.companyId!;
  let stores = supabaseAdmin.from('stores').select('id, name, code').eq('company_id', companyId).order('name').limit(1000);
  let depts = supabaseAdmin.from('departments').select('id, name, store_id').eq('company_id', companyId).order('name').limit(1000);

  if (auth.role === 'store_manager') {
    if (!auth.storeId) return { stores: [], departments: [] };
    stores = stores.eq('id', auth.storeId);
    depts = depts.eq('store_id', auth.storeId);
    if (auth.departmentId) depts = depts.eq('id', auth.departmentId);
  }

  const [s, d] = await Promise.all([stores, depts]);
  if (s.error || d.error) {
    console.error(s.error ?? d.error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }
  return {
    stores: (s.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, code: r.code as string })),
    departments: (d.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, storeId: r.store_id as string })),
  };
}

/**
 * Création d'un rayon / équipe pour un magasin donné (réservé aux Admin RH).
 */
export async function createDepartment(auth: AuthContext, input: { storeId: string; name: string }) {
  const companyId = auth.companyId!;
  const trimmedName = input.name?.trim();
  if (!trimmedName) {
    throw new AppError(400, 'INVALID_NAME', 'Le nom du rayon est obligatoire.');
  }

  // Vérification que le magasin appartient bien à l'entreprise
  const { data: store } = await supabaseAdmin
    .from('stores')
    .select('id')
    .eq('id', input.storeId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!store) {
    throw new AppError(404, 'STORE_NOT_FOUND', 'Magasin introuvable dans votre entreprise.');
  }

  const { data, error } = await supabaseAdmin
    .from('departments')
    .insert({
      company_id: companyId,
      store_id: input.storeId,
      name: trimmedName,
    })
    .select('id, name, store_id')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new AppError(409, 'DEPARTMENT_ALREADY_EXISTS', 'Ce rayon existe déjà pour ce magasin.');
    }
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la création du rayon.');
  }

  return {
    id: data.id as string,
    name: data.name as string,
    storeId: data.store_id as string,
  };
}
