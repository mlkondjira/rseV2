import { supabaseAdmin } from '../lib/supabase';
import { emitAbsenceCreated, emitAbsenceUpdated } from '../realtime/realtime';
import type { AuthContext } from '../types/roles';
import { AppError } from '../utils/errors';
import { audit } from './audit.service';
import { notifyAbsenceReported } from './push.service';
import type { CreateAbsenceInput, ListAbsencesQuery, UpdateAbsenceStatusInput } from '../validators/absence.validator';

const SELECT_FIELDS = `
  id,
  type,
  status,
  start_date,
  end_date,
  estimated_delay_minutes,
  reason,
  manager_note,
  acknowledged_at,
  created_at,
  updated_at,
  user:users!absences_user_id_company_id_fkey(id, employee_number, first_name, last_name, job_title, phone),
  store:stores!absences_store_id_company_id_fkey(id, name, code),
  department:departments!absences_department_id_store_id_fkey(id, name),
  acknowledged_by_user:users!absences_acknowledged_by_company_id_fkey(id, first_name, last_name, employee_number)
`;

export async function createAbsence(auth: AuthContext, input: CreateAbsenceInput) {
  const companyId = auth.companyId!;
  const userId = auth.userId;

  // Récupérer le magasin et rayon actuels de l'employé
  const { data: userRecord, error: userErr } = await supabaseAdmin
    .from('users')
    .select('store_id, department_id, first_name, last_name')
    .eq('id', userId)
    .single();

  if (userErr || !userRecord) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
  }

  const { data: created, error } = await supabaseAdmin
    .from('absences')
    .insert({
      company_id: companyId,
      user_id: userId,
      store_id: userRecord.store_id ?? auth.storeId ?? null,
      department_id: userRecord.department_id ?? auth.departmentId ?? null,
      type: input.type,
      status: 'pending',
      start_date: input.startDate || new Date().toISOString(),
      end_date: input.endDate || null,
      estimated_delay_minutes: input.estimatedDelayMinutes || null,
      reason: input.reason || null,
    })
    .select(SELECT_FIELDS)
    .single();

  if (error || !created) {
    console.error('Erreur création absence:', error);
    throw new AppError(500, 'INTERNAL_ERROR', 'Impossible d’enregistrer le signalement.');
  }

  // Journal d'audit
  await audit({
    companyId,
    actor: auth,
    action: 'absence.reported',
    targetType: 'absence',
    targetId: created.id,
    metadata: {
      type: input.type,
      delay: input.estimatedDelayMinutes,
      storeId: userRecord.store_id,
    },
  });

  // Signal en temps réel pour le chef de magasin et les RH
  emitAbsenceCreated({
    companyId,
    storeId: userRecord.store_id,
    departmentId: userRecord.department_id,
    absenceId: created.id,
  });
  void notifyAbsenceReported({ companyId, storeId: userRecord.store_id, departmentId: userRecord.department_id, reporterId: userId })
    .catch((e) => console.error('Échec de la notification push de signalement', e));

  return created;
}

export async function listAbsences(auth: AuthContext, query: ListAbsencesQuery) {
  const companyId = auth.companyId!;
  const page = query.page || 1;
  const limit = query.limit || 30;
  const offset = (page - 1) * limit;

  let q = supabaseAdmin
    .from('absences')
    .select(SELECT_FIELDS, { count: 'exact' })
    .eq('company_id', companyId);

  // Filtrage selon le rôle :
  if (auth.role === 'employee') {
    // Un employé ne voit que SES signalements
    q = q.eq('user_id', auth.userId);
  } else if (auth.role === 'store_manager') {
    // Un manager de rayon ne voit que les signalements de son équipe.
    if (auth.storeId) {
      q = q.eq('store_id', auth.storeId);
      if (auth.departmentId) q = q.eq('department_id', auth.departmentId);
    } else {
      q = q.eq('user_id', auth.userId);
    }
  } else if (auth.role === 'hr_admin') {
    // RH voit tout, optionnellement filtré par magasin
    if (query.storeId) {
      q = q.eq('store_id', query.storeId);
    }
  }

  if (query.status) {
    q = q.eq('status', query.status);
  }
  if (query.type) {
    q = q.eq('type', query.type);
  }

  const { data, count, error } = await q
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error('Erreur listing absences:', error);
    throw new AppError(500, 'INTERNAL_ERROR', 'Impossible de récupérer les signalements.');
  }

  return {
    items: data || [],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit),
  };
}

export async function updateAbsenceStatus(auth: AuthContext, id: string, input: UpdateAbsenceStatusInput) {
  const companyId = auth.companyId!;

  // Vérification d'autorisation (Manager ou RH uniquement)
  if (auth.role !== 'hr_admin' && auth.role !== 'store_manager') {
    throw new AppError(403, 'FORBIDDEN', 'Action réservée aux responsables.');
  }

  // Récupérer le signalement pour vérifier le magasin
  const { data: existing, error: findErr } = await supabaseAdmin
    .from('absences')
    .select('id, company_id, store_id, department_id, user_id, status')
    .eq('id', id)
    .eq('company_id', companyId)
    .single();

  if (findErr || !existing) {
    throw new AppError(404, 'NOT_FOUND', 'Signalement introuvable.');
  }

  if (auth.role === 'store_manager' && (existing.store_id !== auth.storeId || (auth.departmentId && existing.department_id !== auth.departmentId))) {
    throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez traiter que les signalements de votre périmètre.');
  }

  const { data: updated, error } = await supabaseAdmin
    .from('absences')
    .update({
      status: input.status,
      manager_note: input.managerNote !== undefined ? input.managerNote : undefined,
      acknowledged_by: auth.userId,
      acknowledged_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('company_id', companyId)
    .select(SELECT_FIELDS)
    .single();

  if (error || !updated) {
    console.error('Erreur update absence:', error);
    throw new AppError(500, 'INTERNAL_ERROR', 'Impossible de mettre à jour le statut.');
  }

  // Audit
  await audit({
    companyId,
    actor: auth,
    action: 'absence.status_updated',
    targetType: 'absence',
    targetId: id,
    metadata: {
      oldStatus: existing.status,
      newStatus: input.status,
      note: input.managerNote,
    },
  });

  // Notifier l'employé concerné
  emitAbsenceUpdated({
    companyId,
    userId: existing.user_id,
    absenceId: id,
    status: input.status,
  });

  return updated;
}
