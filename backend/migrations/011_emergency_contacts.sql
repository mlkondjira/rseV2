-- =====================================================================
-- 011 : Annuaire d'urgence & Référents Sécurité / SST (Phase 4)
-- =====================================================================

create type emergency_category as enum (
  'sst',          -- Sauveteurs Secouristes du Travail
  'security',     -- Guide d'évacuation, PC Sécurité, Alarme
  'management',   -- Astreinte Direction / Responsable de garde
  'medical',      -- SAMU, Pompiers, Médecine du travail
  'maintenance'   -- Dépannage critique (Froid, Électricité)
);

create table emergency_contacts (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references companies(id) on delete cascade,
  store_id     uuid references stores(id) on delete cascade, -- null = numéro national/entreprise
  category     emergency_category not null default 'sst',
  title        text not null check (length(title) <= 100),
  contact_name text check (contact_name is null or length(contact_name) <= 100),
  phone        text not null check (length(phone) <= 30),
  user_id      uuid,
  is_duty      boolean not null default false,
  notes        text check (notes is null or length(notes) <= 300),
  position     int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  unique (id, company_id),
  foreign key (user_id, company_id) references users(id, company_id) on delete set null
);

create index emergency_contacts_store_idx on emergency_contacts(company_id, store_id, category);
create index emergency_contacts_duty_idx on emergency_contacts(company_id, is_duty) where is_duty = true;

create trigger trg_emergency_contacts_upd before update on emergency_contacts for each row execute function set_updated_at();

-- RLS
alter table emergency_contacts enable row level security;
revoke all on emergency_contacts from anon;

-- Tout salarié actif peut consulter les urgences de son magasin ou générales
create policy emergency_contacts_select on emergency_contacts for select to authenticated
  using (
    company_id = (select app.company_id()) and (
      store_id is null
      or store_id = (select app.store_id())
      or (select app.role()) in ('hr_admin', 'store_manager')
    )
  );

-- Gestion réservée aux RH et Managers
create policy emergency_contacts_write_hr on emergency_contacts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');

create policy emergency_contacts_write_manager on emergency_contacts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and (store_id = (select app.store_id()) or store_id is null))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and (store_id = (select app.store_id()) or store_id is null));
