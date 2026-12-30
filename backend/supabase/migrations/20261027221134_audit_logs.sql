-- =====================================================================
-- 004 : journal d'audit (immuable)
-- Trace QUI a fait QUOI, QUAND et D'OÙ sur les actions sensibles.
-- Volontairement SANS clés étrangères : le journal est un registre autonome qui ne doit ni bloquer
-- une suppression de données, ni être modifié par une cascade.
-- =====================================================================
create table audit_logs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  company_id  uuid,                      -- NULL = action de plateforme (super_admin)
  actor_id    uuid,                      -- NULL = acteur non authentifié (ex: échec de connexion)
  actor_role  user_role,
  action      text not null,             -- ex: user.status_changed
  target_type text,                      -- ex: user, post, comment
  target_id   uuid,
  metadata    jsonb not null default '{}'::jsonb,   -- JAMAIS de mot de passe, token ni donnée personnelle brute
  ip          text,
  user_agent  text,
  constraint audit_logs_action_format check (action ~ '^[a-z_]+\.[a-z_]+$')
);

create index audit_logs_company_time_idx   on audit_logs (company_id, created_at desc, id desc);
create index audit_logs_company_action_idx on audit_logs (company_id, action, created_at desc);
create index audit_logs_target_idx         on audit_logs (company_id, target_id, created_at desc);
create index audit_logs_actor_idx          on audit_logs (company_id, actor_id, created_at desc);

-- Immuabilité : aucune modification, et suppression uniquement par la fonction de purge ci-dessous.
create or replace function audit_logs_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('app.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'audit_logs est en ajout seul (% interdit)', tg_op;
end $$;

create trigger trg_audit_logs_guard
  before update or delete on audit_logs
  for each row execute function audit_logs_guard();
create trigger trg_audit_logs_no_truncate
  before truncate on audit_logs
  for each statement execute function audit_logs_guard();

-- Rétention : à planifier (pg_cron, ex. mensuel). Minimum 90 jours pour éviter un effacement accidentel.
create or replace function purge_audit_logs(p_days integer) returns bigint
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if p_days < 90 then
    raise exception 'Rétention minimale : 90 jours';
  end if;
  perform set_config('app.audit_purge', 'on', true);   -- valable pour cette transaction uniquement
  delete from audit_logs where created_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function purge_audit_logs(integer) from public, anon, authenticated;
grant execute on function purge_audit_logs(integer) to service_role;

-- Accès : écriture par le back-end (service_role) uniquement ; lecture par les Admins RH de leur entreprise.
alter table audit_logs enable row level security;
revoke all on audit_logs from anon, authenticated;
grant select on audit_logs to authenticated;
create policy audit_logs_hr_select on audit_logs for select to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');
