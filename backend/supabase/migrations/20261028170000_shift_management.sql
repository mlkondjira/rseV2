-- =====================================================================
-- 010 : Gestion avancée des plannings (Shifts journaliers & Bourse d'échanges)
-- =====================================================================

create type shift_swap_status as enum (
  'pending_peer',     -- En attente d'acceptation par le collègue ciblé
  'pending_manager',  -- Accepté par le collègue, en attente de validation manager
  'approved',         -- Validé par le manager (créneaux échangés)
  'rejected',         -- Refusé par le collègue ou le manager
  'cancelled'         -- Annulé par le demandeur
);

-- 1. Table des shifts journaliers
create table shifts (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references companies(id) on delete cascade,
  user_id          uuid not null,
  store_id         uuid not null,
  department_id    uuid,
  date             date not null,
  start_time       time not null,
  end_time         time not null,
  break_minutes    int not null default 0 check (break_minutes >= 0),
  role_label       text check (role_label is null or length(role_label) <= 100),
  notes            text check (notes is null or length(notes) <= 1000),
  is_modified      boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  unique (id, company_id),
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade,
  foreign key (store_id, company_id) references stores(id, company_id) on delete cascade,
  foreign key (department_id, store_id) references departments(id, store_id) on delete set null,

  constraint shift_end_after_start check (end_time > start_time)
);

create index shifts_user_date_idx on shifts(company_id, user_id, date);
create index shifts_store_date_idx on shifts(company_id, store_id, date);
create index shifts_team_date_idx on shifts(company_id, department_id, date);

create trigger trg_shifts_upd before update on shifts for each row execute function set_updated_at();

-- 2. Table des demandes d'échange de shift
create table shift_swaps (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies(id) on delete cascade,
  requester_id       uuid not null,
  requester_shift_id uuid not null,
  target_user_id     uuid,                      -- null si bourse ouverte à toute l'équipe
  target_shift_id    uuid,                      -- shift proposé en contrepartie
  status             shift_swap_status not null default 'pending_peer',
  reason             text check (reason is null or length(reason) <= 500),
  manager_id         uuid,
  manager_comment    text check (manager_comment is null or length(manager_comment) <= 500),
  decided_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  unique (id, company_id),
  foreign key (requester_id, company_id) references users(id, company_id) on delete cascade,
  foreign key (requester_shift_id, company_id) references shifts(id, company_id) on delete cascade,
  foreign key (target_user_id, company_id) references users(id, company_id) on delete cascade,
  foreign key (target_shift_id, company_id) references shifts(id, company_id) on delete cascade,
  foreign key (manager_id, company_id) references users(id, company_id) on delete set null
);

create index shift_swaps_requester_idx on shift_swaps(company_id, requester_id, status);
create index shift_swaps_target_idx on shift_swaps(company_id, target_user_id, status);
create index shift_swaps_pending_manager_idx on shift_swaps(company_id, status) where status = 'pending_manager';

create trigger trg_shift_swaps_upd before update on shift_swaps for each row execute function set_updated_at();

-- RLS
alter table shifts enable row level security;
revoke all on shifts from anon;

create policy shifts_select on shifts for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
    or user_id = (select app.current_user_id())
    or (store_id = (select app.store_id()) and (department_id is null or department_id = (select app.department_id())))
  ));

create policy shifts_manage_hr on shifts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');

create policy shifts_manage_manager on shifts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and store_id = (select app.store_id()))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and store_id = (select app.store_id()));

alter table shift_swaps enable row level security;
revoke all on shift_swaps from anon;

create policy shift_swaps_select on shift_swaps for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or (select app.role()) = 'store_manager'
    or requester_id = (select app.current_user_id())
    or target_user_id = (select app.current_user_id())
    or target_user_id is null
  ));

create policy shift_swaps_insert on shift_swaps for insert to authenticated
  with check (company_id = (select app.company_id()) and requester_id = (select app.current_user_id()));
