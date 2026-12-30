-- =====================================================================
-- 007 : Signalement d'absence et de retard terrain
-- Permet aux employés de déclarer en 1 clic un retard ou une absence
-- Notifie immédiatement le chef de magasin et les RH
-- =====================================================================

create type absence_type as enum (
  'late',               -- Retard
  'illness',            -- Maladie / Souffrance
  'family_emergency',   -- Urgence familiale
  'transport',          -- Problème de transport / Circulation
  'other'               -- Autre imprévu
);

create type absence_status as enum (
  'pending',            -- Signalé par l'employé (en attente de prise en compte)
  'acknowledged',       -- Pris en compte par le manager / RH
  'justified',          -- Justificatif fourni (ex: arrêt maladie)
  'rejected'            -- Non justifié / Rejeté
);

create table absences (
  id                      uuid primary key default gen_random_uuid(),
  company_id              uuid not null references companies(id) on delete cascade,
  user_id                 uuid not null,
  store_id                uuid,
  department_id           uuid,
  type                    absence_type not null,
  status                  absence_status not null default 'pending',
  start_date              timestamptz not null default now(),
  end_date                timestamptz,
  estimated_delay_minutes integer check (estimated_delay_minutes is null or (estimated_delay_minutes > 0 and estimated_delay_minutes <= 1440)),
  reason                  text check (reason is null or length(reason) <= 1000),
  manager_note            text check (manager_note is null or length(manager_note) <= 1000),
  acknowledged_by         uuid,
  acknowledged_at         timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  unique (id, company_id),
  foreign key (user_id, company_id)         references users(id, company_id) on delete cascade,
  foreign key (store_id, company_id)        references stores(id, company_id) on delete set null,
  foreign key (department_id, store_id)     references departments(id, store_id) on delete set null,
  foreign key (acknowledged_by, company_id) references users(id, company_id) on delete set null
);

-- Index pour recherches rapides
create index absences_company_created_idx on absences (company_id, created_at desc);
create index absences_user_created_idx    on absences (user_id, created_at desc);
create index absences_store_status_idx    on absences (company_id, store_id, status, created_at desc);

-- Mise à jour automatique de updated_at
create trigger trg_absences_upd before update on absences for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table absences enable row level security;
revoke all on absences from anon;

-- Lecture :
-- - Employé : ses propres signalements
-- - Manager : tous les signalements de son magasin
-- - RH Admin : tous les signalements de l'entreprise
create policy absences_select_employee on absences for select to authenticated
  using (
    company_id = (select app.company_id()) and (
      user_id = (select app.current_user_id())
      or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
      or (select app.role()) = 'hr_admin'
    )
  );

-- Création :
-- Tout employé peut créer son propre signalement
create policy absences_insert on absences for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and user_id = (select app.current_user_id())
  );

-- Mise à jour (Prise en compte / Statut) :
-- Uniquement le manager de ce magasin ou un RH Admin
create policy absences_update_managers on absences for update to authenticated
  using (
    company_id = (select app.company_id()) and (
      (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
    )
  )
  with check (
    company_id = (select app.company_id()) and (
      (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
    )
  );
