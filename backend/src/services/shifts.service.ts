import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { mondayOf, todayIso } from '../utils/week';
import { audit } from './audit.service';
import { emitShiftSwapCreated, emitShiftSwapUpdated } from '../realtime/realtime';
import { notifyShiftSwap, notifyShiftUpdated } from './push.service';
import type { AuthContext } from '../types/roles';
import type {
  CreateShiftInput,
  CreateShiftSwapInput,
  ListShiftsQuery,
  ListShiftSwapsQuery,
  ManagerDecideSwapInput,
  PeerResponseSwapInput,
  UpdateShiftInput,
} from '../validators/shift.validator';

const SHIFT_SELECT = `
  id, company_id, user_id, store_id, department_id, date, start_time, end_time,
  break_minutes, role_label, notes, is_modified, created_at, updated_at,
  user:users!shifts_user_id_company_id_fkey(id, first_name, last_name, employee_number),
  store:stores(id, name),
  department:departments(id, name)
`;

const SWAP_SELECT = `
  id, company_id, requester_id, requester_shift_id, target_user_id, target_shift_id,
  status, reason, manager_id, manager_comment, decided_at, created_at, updated_at,
  requester:users!shift_swaps_requester_id_company_id_fkey(id, first_name, last_name, employee_number),
  target_user:users!shift_swaps_target_user_id_company_id_fkey(id, first_name, last_name, employee_number),
  requester_shift:shifts!shift_swaps_requester_shift_id_company_id_fkey!inner(id, date, start_time, end_time, role_label, store_id),
  target_shift:shifts!shift_swaps_target_shift_id_company_id_fkey(id, date, start_time, end_time, role_label),
  manager:users!shift_swaps_manager_id_company_id_fkey(id, first_name, last_name)
`;

function canManageStore(auth: AuthContext, storeId: string, departmentId: string | null = null): boolean {
  if (auth.role === 'hr_admin') return true;
  if (auth.role === 'store_manager' && auth.storeId === storeId && (!auth.departmentId || auth.departmentId === departmentId)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Shifts Journaliers
// ---------------------------------------------------------------------------

export async function listShifts(auth: AuthContext, q: ListShiftsQuery) {
  const companyId = auth.companyId!;
  let query = supabaseAdmin.from('shifts').select(SHIFT_SELECT).eq('company_id', companyId);

  if (auth.role === 'employee') {
    if (!auth.storeId) return [];
    // Un employé voit ses shifts et ceux de son équipe / magasin
    if (q.userId) {
      if (q.userId !== auth.userId) {
        throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez consulter que vos propres créneaux.');
      }
      query = query.eq('user_id', q.userId);
    } else {
      query = query.eq('store_id', auth.storeId);
      if (auth.departmentId) {
        query = query.or(`department_id.eq.${auth.departmentId},department_id.is.null`);
      }
    }
  } else if (auth.role === 'store_manager') {
    if (!auth.storeId) return [];
    query = query.eq('store_id', auth.storeId);
    if (auth.departmentId) {
      if (q.departmentId && q.departmentId !== auth.departmentId) return [];
      query = query.eq('department_id', auth.departmentId);
    }
    if (q.departmentId) query = query.eq('department_id', q.departmentId);
    if (q.userId) query = query.eq('user_id', q.userId);
  } else {
    // HR Admin
    if (q.storeId) query = query.eq('store_id', q.storeId);
    if (q.departmentId) query = query.eq('department_id', q.departmentId);
    if (q.userId) query = query.eq('user_id', q.userId);
  }

  if (q.startDate) query = query.gte('date', q.startDate);
  if (q.endDate) query = query.lte('date', q.endDate);

  const { data, error } = await query
    .order('date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) {
    console.error('Erreur listShifts:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la récupération des shifts.');
  }

  return (data || []).map(formatShiftDto);
}

export async function createShift(auth: AuthContext, input: CreateShiftInput) {
  const companyId = auth.companyId!;

  // Vérifier le salarié cible
  const { data: targetUser } = await supabaseAdmin
    .from('users')
    .select('id, store_id, department_id')
    .eq('id', input.userId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!targetUser) throw new AppError(404, 'USER_NOT_FOUND', 'Employé introuvable.');

  const storeId = input.storeId || targetUser.store_id;
  if (!storeId) throw new AppError(400, 'STORE_REQUIRED', 'Magasin requis pour ce shift.');
  if (targetUser.store_id !== storeId) {
    throw new AppError(400, 'INVALID_TARGET', 'Le magasin du shift doit correspondre au magasin du salarié.');
  }

  const departmentId = input.departmentId !== undefined ? input.departmentId : targetUser.department_id;
  if (auth.role === 'store_manager' && auth.departmentId && targetUser.department_id !== auth.departmentId) {
    throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez planifier que les salariés de votre rayon.');
  }
  if (!canManageStore(auth, storeId, departmentId)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à gérer les plannings de ce magasin et de ce rayon.');
  }

  // Vérifier les chevauchements pour ce même employé le même jour
  const { data: overlaps, error: overlapError } = await supabaseAdmin
    .from('shifts')
    .select('id, start_time, end_time')
    .eq('company_id', companyId)
    .eq('user_id', input.userId)
    .eq('date', input.date);

  if (overlapError) {
    console.error('Erreur vérification chevauchement:', overlapError);
    throw new AppError(500, 'INTERNAL', 'Impossible de vérifier les conflits de planning.');
  }

  const hasOverlap = (overlaps || []).some((s: any) => {
    return input.startTime < s.end_time && input.endTime > s.start_time;
  });

  if (hasOverlap) {
    throw new AppError(409, 'SHIFT_OVERLAP', 'Cet employé a déjà un créneau qui chevauche ces horaires.');
  }

  const { data, error } = await supabaseAdmin
    .from('shifts')
    .insert({
      company_id: companyId,
      user_id: input.userId,
      store_id: storeId,
      department_id: departmentId,
      date: input.date,
      start_time: input.startTime,
      end_time: input.endTime,
      break_minutes: input.breakMinutes ?? 0,
      role_label: input.roleLabel || null,
      notes: input.notes || null,
      is_modified: false,
    })
    .select(SHIFT_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur createShift:', error);
    if (error?.code === '23P01') {
      throw new AppError(409, 'SHIFT_OVERLAP', 'Cet employé a déjà un créneau qui chevauche ces horaires.');
    }
    throw new AppError(500, 'INTERNAL', 'Impossible de créer le shift.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'shift.created',
    targetType: 'shift',
    targetId: data.id,
    metadata: { userId: input.userId, date: input.date, hours: `${input.startTime}-${input.endTime}` },
  });

  return formatShiftDto(data);
}

export async function updateShift(auth: AuthContext, id: string, input: UpdateShiftInput) {
  const companyId = auth.companyId!;

  const { data: current } = await supabaseAdmin
    .from('shifts')
    .select('id, store_id, department_id, user_id, date, start_time, end_time')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!current) throw new AppError(404, 'NOT_FOUND', 'Shift introuvable.');

  if (!canManageStore(auth, current.store_id, current.department_id)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à modifier ce créneau.');
  }

  if (input.userId && input.userId !== current.user_id) {
    const { data: targetUser } = await supabaseAdmin
      .from('users')
      .select('id, store_id, department_id')
      .eq('id', input.userId)
      .eq('company_id', companyId)
      .maybeSingle();
    if (!targetUser) throw new AppError(404, 'USER_NOT_FOUND', 'Employé introuvable.');
    if (targetUser.store_id !== current.store_id) {
      throw new AppError(400, 'INVALID_TARGET', 'Le salarié affecté doit appartenir au magasin de ce shift.');
    }
    if (auth.role === 'store_manager' && auth.departmentId && targetUser.department_id !== auth.departmentId) {
      throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez affecter que des salariés de votre rayon.');
    }
  }

  const nextUserId = input.userId ?? current.user_id;
  const nextDate = input.date ?? current.date;
  const nextStartTime = input.startTime ?? current.start_time;
  const nextEndTime = input.endTime ?? current.end_time;
  const { data: overlaps, error: overlapError } = await supabaseAdmin
    .from('shifts')
    .select('id, start_time, end_time')
    .eq('company_id', companyId)
    .eq('user_id', nextUserId)
    .eq('date', nextDate)
    .neq('id', id);
  if (overlapError) {
    console.error('Erreur vérification chevauchement:', overlapError);
    throw new AppError(500, 'INTERNAL', 'Impossible de vérifier les conflits de planning.');
  }
  const hasOverlap = (overlaps || []).some((s: any) => nextStartTime < s.end_time && nextEndTime > s.start_time);
  if (hasOverlap) {
    throw new AppError(409, 'SHIFT_OVERLAP', 'Cet employé a déjà un créneau qui chevauche ces horaires.');
  }

  const timeChanged =
    (input.startTime && input.startTime !== current.start_time) ||
    (input.endTime && input.endTime !== current.end_time) ||
    (input.date && input.date !== current.date);

  const patch: Record<string, any> = {};
  if (input.userId) patch.user_id = input.userId;
  if (input.date) patch.date = input.date;
  if (input.startTime) patch.start_time = input.startTime;
  if (input.endTime) patch.end_time = input.endTime;
  if (input.breakMinutes !== undefined) patch.break_minutes = input.breakMinutes;
  if (input.roleLabel !== undefined) patch.role_label = input.roleLabel;
  if (input.notes !== undefined) patch.notes = input.notes;
  const nextDepartmentId = input.departmentId !== undefined ? input.departmentId : current.department_id;
  if (auth.role === 'store_manager' && auth.departmentId && nextDepartmentId !== auth.departmentId) {
    throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez modifier que les créneaux de votre rayon.');
  }
  if (input.departmentId !== undefined) patch.department_id = input.departmentId;

  // Marquer comme modifié si les horaires ont changé, pour alerter le salarié
  if (timeChanged) {
    patch.is_modified = true;
  } else if (input.isModified !== undefined) {
    patch.is_modified = input.isModified;
  }

  const { data, error } = await supabaseAdmin
    .from('shifts')
    .update(patch)
    .eq('id', id)
    .eq('company_id', companyId)
    .select(SHIFT_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur updateShift:', error);
    if (error?.code === '23P01') {
      throw new AppError(409, 'SHIFT_OVERLAP', 'Cet employé a déjà un créneau qui chevauche ces horaires.');
    }
    throw new AppError(500, 'INTERNAL', 'Impossible de mettre à jour le shift.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'shift.updated',
    targetType: 'shift',
    targetId: id,
    metadata: { timeChanged, patch },
  });

  if (timeChanged || (input.userId && input.userId !== current.user_id)) {
    void notifyShiftUpdated({
      companyId,
      userId: nextUserId,
      date: nextDate,
      startTime: nextStartTime,
      endTime: nextEndTime,
      weekStart: mondayOf(nextDate),
    });
  }

  return formatShiftDto(data);
}

export async function deleteShift(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;

  const { data: current } = await supabaseAdmin
    .from('shifts')
    .select('id, store_id, department_id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!current) throw new AppError(404, 'NOT_FOUND', 'Shift introuvable.');

  if (!canManageStore(auth, current.store_id, current.department_id)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à supprimer ce créneau.');
  }

  const { error } = await supabaseAdmin
    .from('shifts')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId);

  if (error) {
    console.error('Erreur deleteShift:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la suppression.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'shift.deleted',
    targetType: 'shift',
    targetId: id,
  });

  return { ok: true };
}

export async function acknowledgeShift(auth: AuthContext, id: string) {
  const companyId = auth.companyId!;

  const { data: current } = await supabaseAdmin
    .from('shifts')
    .select('id, user_id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!current) throw new AppError(404, 'NOT_FOUND', 'Shift introuvable.');
  if (current.user_id !== auth.userId) throw new AppError(403, 'FORBIDDEN', 'Ce shift ne vous appartient pas.');

  await supabaseAdmin
    .from('shifts')
    .update({ is_modified: false })
    .eq('id', id)
    .eq('company_id', companyId);

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Bourse d'Échange de Shifts (Shift Swapping)
// ---------------------------------------------------------------------------

export async function createSwapRequest(auth: AuthContext, input: CreateShiftSwapInput) {
  const companyId = auth.companyId!;

  // 1. Vérifier le shift du demandeur
  const { data: requesterShift } = await supabaseAdmin
    .from('shifts')
    .select('id, user_id, date, store_id, department_id')
    .eq('id', input.requesterShiftId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!requesterShift) throw new AppError(404, 'SHIFT_NOT_FOUND', 'Shift à échanger introuvable.');
  if (requesterShift.user_id !== auth.userId) {
    throw new AppError(403, 'FORBIDDEN', 'Vous ne pouvez échanger que vos propres shifts.');
  }
  if (!auth.departmentId || requesterShift.department_id !== auth.departmentId) {
    throw new AppError(400, 'SWAP_DEPARTMENT_REQUIRED', 'Une permutation est possible uniquement pour un shift affecté à votre rayon.');
  }
  if (requesterShift.date < todayIso()) {
    throw new AppError(400, 'PAST_SHIFT', 'Une permutation ne peut être demandée que pour un créneau dont la date n’est pas passée.');
  }

  // 2. Vérifier que le collègue ciblé appartient au même magasin.
  let targetUserId = input.targetUserId || null;
  if (targetUserId) {
    const { data: targetUser } = await supabaseAdmin
      .from('users')
      .select('id, store_id, department_id')
      .eq('id', targetUserId)
      .eq('company_id', companyId)
      .maybeSingle();
    if (!targetUser || targetUser.store_id !== requesterShift.store_id) {
      throw new AppError(404, 'TARGET_USER_NOT_FOUND', 'Le collègue doit appartenir au même magasin.');
    }
    if (targetUser.department_id !== auth.departmentId) {
      throw new AppError(400, 'SWAP_DIFFERENT_DEPARTMENT', 'Les deux employés doivent appartenir au même rayon pour permuter leurs horaires.');
    }
    if (targetUserId === auth.userId) throw new AppError(400, 'INVALID_SWAP', 'Impossible de proposer un échange avec vous-même.');
  }

  // 3. Vérifier le shift cible, s'il est spécifié.
  if (input.targetShiftId) {
    const { data: targetShift } = await supabaseAdmin
      .from('shifts')
      .select('id, user_id, store_id, department_id, date')
      .eq('id', input.targetShiftId)
      .eq('company_id', companyId)
      .maybeSingle();

    if (!targetShift) throw new AppError(404, 'TARGET_SHIFT_NOT_FOUND', 'Shift proposé en échange introuvable.');
    if (targetShift.store_id !== requesterShift.store_id) {
      throw new AppError(400, 'INVALID_SWAP', 'Les deux créneaux doivent appartenir au même magasin.');
    }
    if (targetShift.department_id !== auth.departmentId) {
      throw new AppError(400, 'SWAP_DIFFERENT_DEPARTMENT', 'Les deux créneaux doivent être affectés au même rayon.');
    }
    if (targetShift.date < todayIso()) {
      throw new AppError(400, 'PAST_COUNTER_SHIFT', 'Un créneau passé ne peut pas être proposé.');
    }
    if (mondayOf(targetShift.date) !== mondayOf(requesterShift.date)) {
      throw new AppError(400, 'DIFFERENT_SWAP_WEEK', 'Les deux créneaux d’une permutation doivent être dans la même semaine (du lundi au dimanche).');
    }
    if (targetShift.user_id === auth.userId) {
      throw new AppError(400, 'INVALID_SWAP', 'Impossible d’échanger un shift avec vous-même.');
    }
    const { data: targetShiftOwner } = await supabaseAdmin
      .from('users').select('department_id').eq('id', targetShift.user_id).eq('company_id', companyId).maybeSingle();
    if (targetShiftOwner?.department_id !== auth.departmentId) {
      throw new AppError(400, 'SWAP_DIFFERENT_DEPARTMENT', 'Les deux employés doivent appartenir au même rayon pour permuter leurs horaires.');
    }
    if (targetUserId && targetShift.user_id !== targetUserId) {
      throw new AppError(400, 'INVALID_SWAP', 'Le créneau ne correspond pas au collègue choisi.');
    }
    targetUserId = targetShift.user_id;
  }

  // Une offre ouverte attend d'abord la réponse d'un collègue du même magasin.
  const initialStatus = 'pending_peer';

  const { data, error } = await supabaseAdmin
    .from('shift_swaps')
    .insert({
      company_id: companyId,
      requester_id: auth.userId,
      requester_shift_id: input.requesterShiftId,
      target_user_id: targetUserId,
      target_shift_id: input.targetShiftId || null,
      status: initialStatus,
      reason: input.reason || null,
    })
    .select(SWAP_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur createSwapRequest:', error);
    throw new AppError(500, 'INTERNAL', 'Impossible de créer la demande d’échange.');
  }

  await audit({
    companyId,
    actor: auth,
    action: 'shift.swap_requested',
    targetType: 'shift_swap',
    targetId: data.id,
    metadata: { requesterShiftId: input.requesterShiftId, targetUserId },
  });

  emitShiftSwapCreated({
    companyId,
    storeId: requesterShift.store_id,
    departmentId: auth.departmentId,
    requesterId: auth.userId,
    targetUserId,
    swapId: data.id,
  });
  void notifyShiftSwap({
    companyId, storeId: requesterShift.store_id, departmentId: auth.departmentId, requesterId: auth.userId, targetUserId,
    swapId: data.id, status: initialStatus,
  }).catch((e) => console.error('Échec de la notification push d’échange', e));

  return formatSwapDto(data);
}

export async function peerRespondSwap(auth: AuthContext, swapId: string, input: PeerResponseSwapInput) {
  const companyId = auth.companyId!;

  const { data: swap } = await supabaseAdmin
    .from('shift_swaps')
    .select('id, target_user_id, target_shift_id, status, requester_id, requester_shift:shifts!shift_swaps_requester_shift_id_company_id_fkey!inner(store_id, department_id, date)')
    .eq('id', swapId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!swap) throw new AppError(404, 'SWAP_NOT_FOUND', 'Demande d’échange introuvable.');
  if (swap.status !== 'pending_peer') throw new AppError(400, 'INVALID_STATUS', 'Cette demande n’est plus en attente.');
  const requesterStoreId = (swap.requester_shift as any)?.store_id;
  const requesterDepartmentId = (swap.requester_shift as any)?.department_id ?? null;
  if (auth.role !== 'employee' || !auth.storeId || requesterStoreId !== auth.storeId) {
    throw new AppError(403, 'FORBIDDEN', 'Cette proposition est réservée aux collègues du même magasin.');
  }
  if (!auth.departmentId || requesterDepartmentId !== auth.departmentId) {
    throw new AppError(403, 'SWAP_DIFFERENT_DEPARTMENT', 'Une permutation est réservée aux employés du même rayon.');
  }

  // Si l'offre était ciblée, vérifier que c'est bien le bon salarié
  if (swap.target_user_id && swap.target_user_id !== auth.userId) {
    throw new AppError(403, 'FORBIDDEN', 'Cette demande ne vous est pas adressée.');
  }
  const pendingRequesterDate = (swap.requester_shift as any)?.date;
  if (pendingRequesterDate && pendingRequesterDate < todayIso()) {
    throw new AppError(400, 'PAST_SHIFT', 'Cette demande concerne un jour déjà passé et ne peut plus être acceptée.');
  }

  if (!input.accept) {
    // Refus
    const { data: rejected, error: rejectError } = await supabaseAdmin
      .from('shift_swaps')
      .update({ status: 'rejected' })
      .eq('id', swapId)
      .eq('company_id', companyId)
      .eq('status', 'pending_peer')
      .select('id')
      .maybeSingle();
    if (rejectError || !rejected) {
      throw new AppError(409, 'INVALID_STATUS', 'Cette demande vient d’être traitée. Actualisez la liste.');
    }

    emitShiftSwapUpdated({
      companyId, storeId: requesterStoreId, departmentId: requesterDepartmentId, requesterId: swap.requester_id,
      targetUserId: auth.userId, swapId, status: 'rejected',
    });
    void notifyShiftSwap({
      companyId, storeId: requesterStoreId, departmentId: requesterDepartmentId, requesterId: swap.requester_id,
      targetUserId: auth.userId, swapId, status: 'rejected',
    }).catch((e) => console.error('Échec de la notification push d’échange', e));

    return { ok: true, status: 'rejected' };
  }

  // Un échange doit toujours contenir les deux créneaux, et le retour doit
  // appartenir au collègue qui accepte.
  const counterShiftId = input.counterShiftId || swap.target_shift_id;
  if (!counterShiftId) {
    throw new AppError(400, 'COUNTER_SHIFT_REQUIRED', 'Choisissez le créneau que vous proposez en échange.');
  }
  const { data: counterShift } = await supabaseAdmin
    .from('shifts')
    .select('id, user_id, store_id, department_id, date')
    .eq('id', counterShiftId)
    .eq('company_id', companyId)
    .maybeSingle();
  if (!counterShift || counterShift.user_id !== auth.userId || counterShift.store_id !== requesterStoreId) {
    throw new AppError(400, 'INVALID_COUNTER_SHIFT', 'Le créneau proposé doit vous appartenir et être dans le même magasin.');
  }
  if (counterShift.department_id !== auth.departmentId) {
    throw new AppError(400, 'SWAP_DIFFERENT_DEPARTMENT', 'Les deux créneaux doivent être affectés au même rayon.');
  }
  if (counterShift.date < todayIso()) {
    throw new AppError(400, 'PAST_COUNTER_SHIFT', 'Un créneau passé ne peut pas être proposé.');
  }
  const requesterShiftDate = (swap.requester_shift as any)?.date;
  if (!requesterShiftDate || mondayOf(counterShift.date) !== mondayOf(requesterShiftDate)) {
    throw new AppError(400, 'DIFFERENT_SWAP_WEEK', 'Choisissez un créneau situé dans la même semaine (du lundi au dimanche) que la demande.');
  }

  // Acceptation par le collègue => passe en attente manager avec les 2 shifts.
  const updateData: Record<string, any> = {
    status: 'pending_manager',
    target_user_id: auth.userId,
    target_shift_id: counterShiftId,
  };

  const { data, error } = await supabaseAdmin
    .from('shift_swaps')
    .update(updateData)
    .eq('id', swapId)
    .eq('company_id', companyId)
    .eq('status', 'pending_peer')
    .select(SWAP_SELECT)
    .single();

  if (error || !data) {
    console.error('Erreur peerRespondSwap:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la réponse.');
  }

  const managerDepartmentId = requesterDepartmentId === counterShift.department_id ? requesterDepartmentId : null;
  emitShiftSwapUpdated({
    companyId, storeId: requesterStoreId, departmentId: managerDepartmentId, requesterId: swap.requester_id,
    targetUserId: auth.userId, swapId, status: 'pending_manager',
  });
  void notifyShiftSwap({
    companyId, storeId: requesterStoreId, departmentId: managerDepartmentId, requesterId: swap.requester_id,
    targetUserId: auth.userId, swapId, status: 'pending_manager',
  }).catch((e) => console.error('Échec de la notification push d’échange', e));

  return formatSwapDto(data);
}

export async function managerDecideSwap(auth: AuthContext, swapId: string, input: ManagerDecideSwapInput) {
  const companyId = auth.companyId!;

  // Défense en profondeur : ne jamais laisser un compte RH décider d'un échange,
  // même si cette fonction est appelée depuis une autre route par erreur.
  if (auth.role !== 'store_manager') {
    throw new AppError(403, 'FORBIDDEN', 'Seul le manager du magasin peut valider ou refuser cet échange.');
  }

  const { data: swap } = await supabaseAdmin
    .from('shift_swaps')
    .select(`
      id, company_id, status, requester_id, target_user_id, requester_shift_id, target_shift_id,
      requester_shift:shifts!shift_swaps_requester_shift_id_company_id_fkey(id, store_id, department_id, user_id, date, start_time, end_time),
      target_shift:shifts!shift_swaps_target_shift_id_company_id_fkey(id, store_id, department_id, user_id, date, start_time, end_time)
    `)
    .eq('id', swapId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (!swap) throw new AppError(404, 'SWAP_NOT_FOUND', 'Demande d’échange introuvable.');

  const requesterShift = swap.requester_shift as any;
  const storeId = requesterShift?.store_id;
  const requesterDepartmentId = requesterShift?.department_id ?? null;
  if (!storeId || !canManageStore(auth, storeId, requesterShift.department_id)) {
    throw new AppError(403, 'FORBIDDEN', 'Non autorisé à arbitrer les échanges de ce magasin.');
  }

  if (swap.status !== 'pending_manager') {
    throw new AppError(400, 'INVALID_STATUS', 'Cette demande n’est pas en attente de validation manager.');
  }

  if (input.status === 'approved') {
    const targetShift = swap.target_shift as any;
    if (!swap.target_shift_id || !swap.target_user_id || !requesterShift || !targetShift) {
      throw new AppError(409, 'COUNTER_SHIFT_REQUIRED', 'Cet échange ne contient pas deux créneaux. Demandez au collègue de proposer un créneau en retour.');
    }
    if (requesterShift.user_id !== swap.requester_id || targetShift.user_id !== swap.target_user_id || targetShift.store_id !== storeId) {
      throw new AppError(409, 'SHIFT_ASSIGNMENT_CHANGED', 'Les affectations ont changé depuis la demande. Actualisez le planning avant de valider.');
    }
    const { data: swapEmployees } = await supabaseAdmin
      .from('users').select('id, department_id').eq('company_id', companyId).in('id', [swap.requester_id, swap.target_user_id]);
    const requesterDepartment = swapEmployees?.find((u) => u.id === swap.requester_id)?.department_id;
    const targetDepartment = swapEmployees?.find((u) => u.id === swap.target_user_id)?.department_id;
    if (!requesterDepartment || requesterDepartment !== targetDepartment || requesterShift.department_id !== requesterDepartment || targetShift.department_id !== requesterDepartment) {
      throw new AppError(409, 'SWAP_DIFFERENT_DEPARTMENT', 'Une permutation n’est valide qu’entre deux employés affectés au même rayon.');
    }
    if (mondayOf(requesterShift.date) !== mondayOf(targetShift.date)) {
      throw new AppError(409, 'DIFFERENT_SWAP_WEEK', 'Les deux créneaux ne sont pas dans la même semaine. Cette demande ne peut pas être approuvée.');
    }
    if (auth.departmentId && targetShift.department_id !== auth.departmentId) {
      throw new AppError(403, 'FORBIDDEN', 'Une permutation entre rayons doit être validée par un manager du magasin.');
    }
    if (requesterShift.date < todayIso() || targetShift.date < todayIso()) {
      throw new AppError(409, 'PAST_SHIFT', 'Cette permutation concerne un créneau déjà passé et ne peut plus être approuvée.');
    }

  }

  const { error: decideError } = await supabaseAdmin.rpc('decide_shift_swap_atomic', {
    p_company_id: companyId,
    p_swap_id: swapId,
    p_manager_id: auth.userId,
    p_decision: input.status,
    p_manager_comment: input.managerComment || null,
  });
  if (decideError) {
    if (decideError.code === 'P0001') {
      throw new AppError(409, 'SHIFT_SWAP_CONFLICT', decideError.message || 'La demande a changé. Actualisez la liste.');
    }
    console.error('Erreur managerDecideSwap:', decideError);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la décision.');
  }

  const { data, error } = await supabaseAdmin.from('shift_swaps').select(SWAP_SELECT)
    .eq('id', swapId).eq('company_id', companyId).single();
  if (error || !data) throw new AppError(500, 'INTERNAL', 'Impossible de relire la demande mise à jour.');

  await audit({
    companyId,
    actor: auth,
    action: 'shift.swap_decided',
    targetType: 'shift_swap',
    targetId: swapId,
    metadata: { decision: input.status, managerComment: input.managerComment },
  });

  emitShiftSwapUpdated({
    companyId,
    storeId,
    departmentId: requesterDepartmentId,
    requesterId: (swap as any).requester_id,
    targetUserId: (swap as any).target_user_id,
    swapId,
    status: input.status,
  });
  void notifyShiftSwap({
    companyId, storeId, departmentId: requesterDepartmentId, requesterId: (swap as any).requester_id,
    targetUserId: (swap as any).target_user_id,
    swapId, status: input.status,
  }).catch((e) => console.error('Échec de la notification push d’échange', e));

  return formatSwapDto(data);
}

export async function listShiftSwaps(auth: AuthContext, q: ListShiftSwapsQuery) {
  const companyId = auth.companyId!;
  let query = supabaseAdmin.from('shift_swaps').select(SWAP_SELECT).eq('company_id', companyId);

  if (q.scope === 'mine') {
    query = query.or(`requester_id.eq.${auth.userId},target_user_id.eq.${auth.userId}`);
  } else if (q.scope === 'open') {
    if (auth.role !== 'employee' || !auth.storeId) return [];
    query = query.eq('status', 'pending_peer').is('target_user_id', null)
      .neq('requester_id', auth.userId)
      .eq('requester_shift.store_id', auth.storeId);
    if (auth.departmentId) query = query.eq('requester_shift.department_id', auth.departmentId);
    else query = query.is('requester_shift.department_id', null);
  } else if (q.scope === 'managed') {
    if (auth.role !== 'hr_admin' && auth.role !== 'store_manager') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux managers et aux RH.');
    }
    query = query.eq('status', 'pending_manager');
    if (auth.role === 'store_manager') {
      if (!auth.storeId) return [];
      query = query.eq('requester_shift.store_id', auth.storeId);
      if (auth.departmentId) {
        query = query.eq('requester_shift.department_id', auth.departmentId)
          .eq('target_shift.department_id', auth.departmentId);
      }
    } else if (q.storeId) {
      query = query.eq('requester_shift.store_id', q.storeId);
    }
  }

  if (q.status) query = query.eq('status', q.status);

  const { data, error } = await query.order('created_at', { ascending: false });

  if (error) {
    console.error('Erreur listShiftSwaps:', error);
    throw new AppError(500, 'INTERNAL', 'Erreur lors de la récupération des échanges.');
  }

  return (data || []).map(formatSwapDto);
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

function formatShiftDto(r: any) {
  return {
    id: r.id,
    userId: r.user_id,
    storeId: r.store_id,
    departmentId: r.department_id,
    date: r.date,
    startTime: r.start_time,
    endTime: r.end_time,
    breakMinutes: r.break_minutes,
    roleLabel: r.role_label,
    notes: r.notes,
    isModified: r.is_modified,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    user: r.user ? {
      id: r.user.id,
      name: `${r.user.first_name} ${r.user.last_name}`,
      employeeNumber: r.user.employee_number,
    } : null,
    storeName: r.store?.name ?? null,
    deptName: r.department?.name ?? null,
  };
}

function formatSwapDto(r: any) {
  return {
    id: r.id,
    status: r.status,
    reason: r.reason,
    managerComment: r.manager_comment,
    decidedAt: r.decided_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    requester: r.requester ? {
      id: r.requester.id,
      name: `${r.requester.first_name} ${r.requester.last_name}`,
      employeeNumber: r.requester.employee_number,
    } : null,
    targetUser: r.target_user ? {
      id: r.target_user.id,
      name: `${r.target_user.first_name} ${r.target_user.last_name}`,
      employeeNumber: r.target_user.employee_number,
    } : null,
    requesterShift: r.requester_shift ? {
      id: r.requester_shift.id,
      date: r.requester_shift.date,
      startTime: r.requester_shift.start_time,
      endTime: r.requester_shift.end_time,
      roleLabel: r.requester_shift.role_label,
    } : null,
    targetShift: r.target_shift ? {
      id: r.target_shift.id,
      date: r.target_shift.date,
      startTime: r.target_shift.start_time,
      endTime: r.target_shift.end_time,
      roleLabel: r.target_shift.role_label,
    } : null,
    manager: r.manager ? {
      id: r.manager.id,
      name: `${r.manager.first_name} ${r.manager.last_name}`,
    } : null,
  };
}
