import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { audit } from './audit.service';
import type { AuthContext } from '../types/roles';
import type {
  CreateEmergencyContactInput,
  ListEmergencyContactsQuery,
  UpdateEmergencyContactInput,
} from '../validators/emergency.validator';

const CONTACT_SELECT = `
  id, company_id, store_id, category, title, contact_name, phone, user_id, is_duty, notes, position, created_at, updated_at,
  user:users!emergency_contacts_user_id_company_id_fkey(id, first_name, last_name, avatar_path, employee_number),
  store:stores(id, name)
`;

function canManage(auth: AuthContext, storeId: string | null): boolean {
  if (auth.role === 'hr_admin') return true;
  if (auth.role === 'store_manager') {
    return !auth.departmentId && !!storeId && !!auth.storeId && auth.storeId === storeId;
  }
  return false;
}

export async function listContacts(auth: AuthContext, q: ListEmergencyContactsQuery) {
  const companyId = auth.companyId!;
  let query = supabaseAdmin
    .from('emergency_contacts')
    .select(CONTACT_SELECT)
    .eq('company_id', companyId);

  // Filtrage magasin
  if (auth.role === 'employee') {
    const filter = auth.storeId
      ? `store_id.is.null,store_id.eq.${auth.storeId}`
      : `store_id.is.null`;
    query = query.or(filter);
  } else if (auth.role === 'store_manager') {
    // Le filtre envoyé par le client ne peut jamais élargir le périmètre manager.
    const sId = auth.storeId;
    const filter = sId ? `store_id.is.null,store_id.eq.${sId}` : `store_id.is.null`;
    query = query.or(filter);
  } else {
    // HR Admin
    if (q.storeId) {
      query = query.or(`store_id.is.null,store_id.eq.${q.storeId}`);
    }
  }

  if (q.category) {
    query = query.eq('category', q.category);
  }

  const { data, error } = await query
    .order('is_duty', { ascending: false })
    .order('position', { ascending: true })
    .order('title', { ascending: true });

  if (error) {
    console.error('Erreur listContacts:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible de récupérer les contacts d’urgence.');
  }

  return (data || []).map(formatContactDto);
}

export async function createContact(auth: AuthContext, input: CreateEmergencyContactInput) {
  const companyId = auth.companyId!;
  const storeId = input.storeId ?? (auth.role === 'store_manager' ? auth.storeId : null);

  if (!canManage(auth, storeId)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à gérer les urgences pour ce périmètre.');
  }
  await assertStoreBelongsToCompany(companyId, storeId);

  const { data, error } = await supabaseAdmin
    .from('emergency_contacts')
    .insert({
      company_id: companyId,
      store_id: storeId,
      category: input.category,
      title: input.title,
      contact_name: input.contactName || null,
      phone: input.phone,
      user_id: input.userId || null,
      is_duty: input.isDuty ?? false,
      notes: input.notes || null,
      position: input.position ?? 0,
    })
    .select(CONTACT_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur createContact:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible d’enregistrer le contact.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'emergency.created',
    targetType: 'emergency',
    targetId: data.id,
    metadata: { title: input.title, category: input.category, phone: input.phone },
  });

  return formatContactDto(data);
}

export async function updateContact(auth: AuthContext, id: string, input: UpdateEmergencyContactInput) {
  const companyId = auth.companyId!;

  const { data: current } = await supabaseAdmin
    .from('emergency_contacts')
    .select('id, store_id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!current) throw new AppError(404, 'NOT_FOUND', 'Contact d’urgence introuvable.');
  if (!canManage(auth, current.store_id)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à modifier ce contact.');
  }

  const nextStoreId = input.storeId !== undefined ? input.storeId : current.store_id;
  if (!canManage(auth, nextStoreId)) {
    throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez pas déplacer ce contact hors de votre magasin.');
  }
  await assertStoreBelongsToCompany(companyId, nextStoreId);

  const patch: Record<string, any> = {};
  if (input.storeId !== undefined) patch.store_id = input.storeId;
  if (input.category !== undefined) patch.category = input.category;
  if (input.title !== undefined) patch.title = input.title;
  if (input.contactName !== undefined) patch.contact_name = input.contactName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.userId !== undefined) patch.user_id = input.userId;
  if (input.isDuty !== undefined) patch.is_duty = input.isDuty;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.position !== undefined) patch.position = input.position;

  const { data, error } = await supabaseAdmin
    .from('emergency_contacts')
    .update(patch)
    .eq('id', id)
    .eq('company_id', companyId)
    .select(CONTACT_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur updateContact:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible de modifier le contact.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'emergency.updated',
    targetType: 'emergency',
    targetId: id,
    metadata: patch,
  });

  return formatContactDto(data);
}

export async function deleteContact(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;

  const { data: current } = await supabaseAdmin
    .from('emergency_contacts')
    .select('id, store_id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!current) throw new AppError(404, 'NOT_FOUND', 'Contact d’urgence introuvable.');
  if (!canManage(auth, current.store_id)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à supprimer ce contact.');
  }

  const { error } = await supabaseAdmin
    .from('emergency_contacts')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId);

  if (error) {
    console.error('Erreur deleteContact:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible de supprimer le contact.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'emergency.deleted',
    targetType: 'emergency',
    targetId: id,
  });

  return { ok: true };
}

async function assertStoreBelongsToCompany(companyId: string, storeId: string | null) {
  if (!storeId) return; // Contact d'entreprise, réservé au RH par canManage().
  const { data, error } = await supabaseAdmin
    .from('stores')
    .select('id')
    .eq('id', storeId)
    .eq('company_id', companyId)
    .maybeSingle();
  if (error) {
    console.error('Erreur validation magasin des contacts d’urgence:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible de vérifier le magasin.');
  }
  if (!data) throw new AppError(400, 'INVALID_STORE', 'Magasin introuvable dans cette entreprise.');
}

function formatContactDto(r: any) {
  return {
    id: r.id,
    storeId: r.store_id,
    category: r.category,
    title: r.title,
    contactName: r.contact_name,
    phone: r.phone,
    userId: r.user_id,
    isDuty: r.is_duty,
    notes: r.notes,
    position: r.position,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    user: r.user ? {
      id: r.user.id,
      name: `${r.user.first_name} ${r.user.last_name}`,
      avatarPath: r.user.avatar_path,
      employeeNumber: r.user.employee_number,
    } : null,
    storeName: r.store?.name ?? null,
  };
}
