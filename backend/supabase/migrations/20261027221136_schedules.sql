-- =====================================================================
-- 006 : plannings hebdomadaires par équipe
-- Un planning = une équipe (rayon) d'un magasin pour UNE semaine (du lundi au dimanche).
-- department_id NULL = planning de tout le magasin (pour le personnel sans rayon).
-- Le contenu est un fichier (PDF ou photo du planning) et/ou une note, dans le même bucket privé
-- `post-media` que les publications (chemin <company_id>/<uuid>.<ext>, URL signées délivrées par l'API).
-- Retour arrière : drop table schedules; drop type schedule_status;
-- =====================================================================
create type schedule_status as enum ('draft', 'published');

create table schedules (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references companies(id) on delete cascade,
  store_id         uuid not null,
  department_id    uuid,                                   -- NULL = tout le magasin
  week_start       date not null,                          -- le LUNDI de la semaine (norme ISO)
  title            text check (title is null or length(title) <= 150),
  notes            text check (notes is null or length(notes) <= 5000),
  file_path        text,
  file_mime        text check (file_mime is null or file_mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes  bigint check (file_size_bytes is null or file_size_bytes > 0),
  status           schedule_status not null default 'draft',
  published_at     timestamptz,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  unique (id, company_id),
  -- Clés composites : magasin, rayon et auteur appartiennent forcément à la même entreprise,
  -- et le rayon au même magasin (impossible de rattacher un planning à une autre entreprise, même avec la clé service)
  foreign key (store_id, company_id)      references stores(id, company_id) on delete cascade,
  foreign key (department_id, store_id)   references departments(id, store_id),
  foreign key (created_by, company_id)    references users(id, company_id),

  constraint schedules_week_is_monday   check (extract(isodow from week_start) = 1),
  constraint schedules_file_complete    check ((file_path is null) = (file_mime is null)),
  -- Le fichier doit être dans le dossier de l'entreprise (même règle que pour les publications)
  constraint schedules_file_in_company  check (file_path is null or file_path like company_id::text || '/%'),
  constraint schedules_published_stamp  check ((status = 'published') = (published_at is not null)),
  constraint schedules_has_content      check (status = 'draft' or file_path is not null or notes is not null)
);

-- Un seul planning par équipe et par semaine (et un seul planning "magasin entier" par semaine)
create unique index schedules_team_week_uniq  on schedules (department_id, week_start) where department_id is not null;
create unique index schedules_store_week_uniq on schedules (store_id, week_start)      where department_id is null;
-- Lecture : "le planning publié de mon équipe, semaines récentes d'abord"
create index schedules_read_idx on schedules (company_id, store_id, week_start desc) where status = 'published';

create trigger trg_schedules_upd before update on schedules for each row execute function set_updated_at();

-- published_at suit automatiquement le statut : l'API n'a qu'à changer `status`
create or replace function schedules_publish_stamp() returns trigger
language plpgsql as $$
begin
  if new.status = 'published' then
    new.published_at = coalesce(new.published_at, now());
  else
    new.published_at = null;
  end if;
  return new;
end $$;
create trigger trg_schedules_stamp before insert or update on schedules
  for each row execute function schedules_publish_stamp();

-- ---------------------------------------------------------------------
-- RLS
--   Admin RH : tous les plannings de l'entreprise (brouillons compris), écriture
--   Manager  : tous les plannings de SON magasin (brouillons compris), écriture
--   Employé  : uniquement les plannings PUBLIÉS de son rayon, ou du magasin entier s'il n'y a pas de rayon ciblé
-- ---------------------------------------------------------------------
alter table schedules enable row level security;
revoke all on schedules from anon;

create policy schedules_select_staff on schedules for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
  ));

create policy schedules_select_audience on schedules for select to authenticated
  using (company_id = (select app.company_id()) and status = 'published' and (
       (department_id is null and store_id = (select app.store_id()))
    or department_id = (select app.department_id())
  ));

create policy schedules_write_hr on schedules for all to authenticated
  using      (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');

create policy schedules_write_manager on schedules for all to authenticated
  using      (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and store_id = (select app.store_id()))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager' and store_id = (select app.store_id()));
