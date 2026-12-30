import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../utils/errors';
import { csvCell } from '../utils/csv';
import { decodeCursor, encodeCursor } from '../utils/cursor';
import { getRequestContext } from '../utils/requestContext';
import { logger } from '../utils/logger';
import type { AuthContext, UserRole } from '../types/roles';
import type { AuditQuery } from '../validators/audit.validator';

export type AuditAction =
  | 'auth.login_failed' | 'auth.account_locked' | 'auth.login_denied' | 'auth.password_changed'
  | 'auth.otp_failed'
  | 'user.created' | 'user.updated' | 'user.status_changed' | 'user.password_reset' | 'user.unlocked'
  | 'users.imported'
  | 'post.created' | 'post.acknowledged' | 'comment.deleted'
  | 'schedule.created' | 'schedule.updated' | 'schedule.deleted'
  | 'absence.reported' | 'absence.status_updated'
  | 'poll.voted'
  | 'shift.created' | 'shift.updated' | 'shift.deleted' | 'shift.swap_requested' | 'shift.swap_decided'
  | 'emergency.created' | 'emergency.updated' | 'emergency.deleted'
  | 'audit.exported';

interface AuditEntry {
  companyId: string | null;
  actor: { userId: string | null; role: UserRole | null } | null; // null = acteur non authentifié ; un AuthContext convient
  action: AuditAction;
  targetType?: 'user' | 'post' | 'comment' | 'schedule' | 'absence' | 'poll' | 'shift' | 'shift_swap' | 'emergency' | 'audit';
  targetId?: string;
  /** Jamais de mot de passe, de token ni de valeur personnelle (nom, téléphone) : seulement ce qui a changé. */
  metadata?: Record<string, unknown>;
}

/**
 * Écrit une ligne d'audit. N'échoue JAMAIS vers l'appelant : une panne du journal ne doit pas empêcher
 * un offboarding urgent. En revanche l'échec est journalisé avec le marqueur AUDIT_WRITE_FAILED :
 * placez-y une alerte (Sentry, Datadog...) pour détecter toute lacune du journal.
 */
export async function audit(e: AuditEntry): Promise<void> {
  try {
    const ctx = getRequestContext();
    const { error } = await supabaseAdmin.from('audit_logs').insert({
      company_id: e.companyId,
      actor_id: e.actor?.userId ?? null,
      actor_role: e.actor?.role ?? null,
      action: e.action,
      target_type: e.targetType ?? null,
      target_id: e.targetId ?? null,
      metadata: e.metadata ?? {},
      ip: ctx?.ip ?? null,
      user_agent: ctx?.userAgent ?? null,
    });
    if (error) throw error;
  } catch (err) {
    logger.error('AUDIT_WRITE_FAILED', { action: e.action, companyId: e.companyId, err });
  }
}

// ---------------------------------------------------------------------------
// Consultation (Admin RH, limitée à SON entreprise)
// ---------------------------------------------------------------------------
interface Row {
  id: string; created_at: string; actor_id: string | null; actor_role: UserRole | null; action: string;
  target_type: string | null; target_id: string | null; metadata: Record<string, unknown>; ip: string | null;
}

async function fetchPage(companyId: string, q: AuditQuery, cursor: string | undefined, limit: number) {
  let query = supabaseAdmin
    .from('audit_logs')
    .select('id, created_at, actor_id, actor_role, action, target_type, target_id, metadata, ip')
    .eq('company_id', companyId); // le tenant vient de req.auth, jamais du client

  if (q.action) query = q.action.endsWith('.') ? query.like('action', `${q.action}%`) : query.eq('action', q.action);
  if (q.actorId) query = query.eq('actor_id', q.actorId);
  if (q.targetId) query = query.eq('target_id', q.targetId);
  if (q.from) query = query.gte('created_at', q.from);
  if (q.to) query = query.lte('created_at', q.to);
  if (cursor) {
    const { ts, id } = decodeCursor(cursor);
    query = query.or(`created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${id})`);
  }

  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1);
  if (error) {
    console.error(error);
    throw new AppError(500, 'INTERNAL', 'Erreur interne.');
  }
  const rows = (data ?? []) as unknown as Row[];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return { page, nextCursor: hasMore ? encodeCursor(page[page.length - 1].created_at, page[page.length - 1].id) : null };
}

/** Noms résolus à la lecture (le journal ne stocke que des identifiants, pas de copie de données personnelles). */
async function resolveActors(companyId: string, rows: Row[]) {
  const ids = [...new Set(rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))];
  const names = new Map<string, { name: string; employeeNumber: string | null }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabaseAdmin
      .from('users').select('id, first_name, last_name, employee_number')
      .eq('company_id', companyId).in('id', ids.slice(i, i + 100));
    (data ?? []).forEach((u) => names.set(u.id, { name: `${u.first_name} ${u.last_name}`, employeeNumber: u.employee_number }));
  }
  return names;
}

export async function listAuditLogs(auth: AuthContext, q: AuditQuery) {
  const companyId = auth.companyId!;
  const { page, nextCursor } = await fetchPage(companyId, q, q.cursor, q.limit);
  const actors = await resolveActors(companyId, page);
  return {
    items: page.map((r) => ({
      id: r.id, createdAt: r.created_at, action: r.action,
      actor: r.actor_id ? { id: r.actor_id, role: r.actor_role, ...(actors.get(r.actor_id) ?? { name: 'Compte supprimé', employeeNumber: null }) } : null,
      targetType: r.target_type, targetId: r.target_id, metadata: r.metadata, ip: r.ip,
    })),
    nextCursor,
  };
}

/** Export CSV (conformité / contrôle) : 5 000 lignes maximum, et l'export lui-même est journalisé. */
export async function exportAuditCsv(auth: AuthContext, q: AuditQuery) {
  const companyId = auth.companyId!;
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 5; i++) {
    const { page, nextCursor } = await fetchPage(companyId, q, cursor, 1000);
    rows.push(...page);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  const actors = await resolveActors(companyId, rows);

  await audit({
    companyId, actor: auth, action: 'audit.exported', targetType: 'audit',
    metadata: { rows: rows.length, filters: { action: q.action, actorId: q.actorId, targetId: q.targetId, from: q.from, to: q.to } },
  });

  const header = 'date;action;acteur;matricule_acteur;role_acteur;cible_type;cible_id;details;ip';
  const lines = rows.map((r) => {
    const a = r.actor_id ? actors.get(r.actor_id) : undefined;
    return [
      r.created_at, r.action, a?.name ?? '', a?.employeeNumber ?? '', r.actor_role ?? '',
      r.target_type ?? '', r.target_id ?? '', JSON.stringify(r.metadata), r.ip ?? '',
    ].map((v) => csvCell(String(v))).join(';');
  });
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
}
