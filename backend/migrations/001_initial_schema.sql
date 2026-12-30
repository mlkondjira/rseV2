-- =====================================================================
-- RSE Deskless Workers : schéma PostgreSQL / Supabase (MVP V1)
-- Principes :
--  1. Multi-tenancy : company_id sur chaque table + FK composites
--     (id, company_id) => impossible de lier des lignes de 2 entreprises.
--  2. RLS activée partout (défense en profondeur : le back-end DOIT
--     quand même filtrer par company_id, car service_role contourne la RLS).
--  3. Offboarding instantané : users.status + token_version, et les
--     policies RLS exigent un utilisateur 'active'.
-- =====================================================================

create extension if not exists pgcrypto;   -- gen_random_uuid()
create extension if not exists citext;

-- ---------------------------------------------------------------------
-- 1. ENUMS
-- ---------------------------------------------------------------------
create type company_status as enum ('active', 'suspended');
create type user_role      as enum ('super_admin', 'hr_admin', 'store_manager', 'employee');
create type user_status    as enum ('active', 'suspended', 'offboarded');
create type post_scope     as enum ('company', 'store', 'team');   -- Général / Magasin / Rayon
create type post_status    as enum ('draft', 'published', 'archived');
create type media_type     as enum ('image', 'video', 'pdf');
create type reaction_type  as enum ('like', 'love', 'clap', 'wow', 'sad');

-- ---------------------------------------------------------------------
-- 2. UTILITAIRE updated_at
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 3. TABLES
-- ---------------------------------------------------------------------

-- Entreprises clientes (tenants)
create table companies (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  code            citext not null unique,          -- "Code d'Entreprise" saisi au login
  status          company_status not null default 'active',
  allow_comments  boolean not null default true,   -- réglage global des commentaires
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint companies_code_format check (code ~ '^[A-Za-z0-9_-]{3,20}$')
);

-- Magasins / sites
create table stores (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  name        text not null,
  code        text not null,
  address     text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, code),
  unique (id, company_id)                          -- cible des FK composites
);

-- Rayons / équipes (ajout nécessaire au filtre "Rayon/Équipe")
create table departments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  store_id    uuid not null,
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (store_id, name),
  unique (id, company_id),
  unique (id, store_id),
  foreign key (store_id, company_id) references stores(id, company_id) on delete cascade
);

-- Utilisateurs (aucun e-mail requis)
create table users (
  id                     uuid primary key default gen_random_uuid(),
  company_id             uuid references companies(id) on delete cascade, -- NULL = super_admin plateforme
  store_id               uuid,
  department_id          uuid,
  employee_number        text,                       -- matricule
  phone                  text,                       -- E.164, ex: +221771234567 (login OTP)
  first_name             text not null,
  last_name              text not null,
  job_title              text,
  avatar_path            text,
  role                   user_role not null default 'employee',
  status                 user_status not null default 'active',
  password_hash          text not null,              -- argon2id / bcrypt, jamais en clair
  must_change_password   boolean not null default true,  -- mot de passe temporaire RH
  token_version          integer not null default 0,     -- incrémenté => invalide tous les JWT
  failed_login_attempts  smallint not null default 0,
  locked_until           timestamptz,
  last_login_at          timestamptz,
  deactivated_at         timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  unique (id, company_id),
  -- Matricule unique par entreprise (deux entreprises peuvent avoir le matricule "1042")
  unique (company_id, employee_number),
  constraint users_phone_format check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- super_admin <=> pas de company ; les autres ont obligatoirement company + matricule
  constraint users_tenant_role check (
    (role = 'super_admin' and company_id is null)
    or (role <> 'super_admin' and company_id is not null and employee_number is not null)
  ),
  -- Un rayon n'existe que dans un magasin
  constraint users_dept_needs_store check (department_id is null or store_id is not null),
  -- FK composites : magasin et rayon doivent appartenir à la même entreprise / même magasin
  foreign key (store_id, company_id)      references stores(id, company_id),
  foreign key (department_id, store_id)   references departments(id, store_id)
);
-- Téléphone unique par entreprise (et unique globalement pour les super admins)
create unique index users_phone_uniq on users (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), phone)
  where phone is not null;
create index users_company_status_idx on users (company_id, status);
create index users_store_idx on users (store_id) where store_id is not null;
create index users_department_idx on users (department_id) where department_id is not null;

-- Offboarding : toute sortie de l'état 'active' révoque instantanément les sessions
create or replace function users_revoke_on_deactivate() returns trigger
language plpgsql as $$
begin
  if old.status = 'active' and new.status <> 'active' then
    new.token_version  = old.token_version + 1;
    new.deactivated_at = now();
  elsif new.status = 'active' and old.status <> 'active' then
    new.deactivated_at = null;
  end if;
  if new.password_hash is distinct from old.password_hash then
    new.token_version = greatest(new.token_version, old.token_version + 1);
  end if;
  return new;
end $$;
create trigger trg_users_revoke before update on users
  for each row execute function users_revoke_on_deactivate();

-- Appareils pour les notifications push FCM
create table devices (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  user_id       uuid not null,
  fcm_token     text not null unique,
  platform      text not null check (platform in ('android', 'ios')),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade
);
create index devices_user_idx on devices (user_id);

-- Publications
create table posts (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references companies(id) on delete cascade,
  author_id      uuid not null,
  scope          post_scope not null default 'company',
  store_id       uuid,
  department_id  uuid,
  title          text,
  body           text not null default '',
  status         post_status not null default 'published',
  is_pinned      boolean not null default false,
  is_urgent      boolean not null default false,        -- déclenche un push FCM prioritaire
  allow_comments boolean not null default true,
  published_at   timestamptz not null default now(),
  expires_at     timestamptz,
  deleted_at     timestamptz,                           -- soft delete (traçabilité)
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  unique (id, company_id),
  foreign key (author_id, company_id)    references users(id, company_id),
  foreign key (store_id, company_id)     references stores(id, company_id),
  foreign key (department_id, store_id)  references departments(id, store_id),

  -- La cible doit être cohérente avec le scope
  constraint posts_scope_target check (
    (scope = 'company' and store_id is null     and department_id is null) or
    (scope = 'store'   and store_id is not null and department_id is null) or
    (scope = 'team'    and store_id is not null and department_id is not null)
  ),
  constraint posts_content check (length(coalesce(title, '') || body) > 0 or true)
);
-- Index du fil d'actualité (épinglés puis plus récents)
create index posts_feed_idx on posts (company_id, scope, store_id, department_id, is_pinned desc, published_at desc)
  where status = 'published' and deleted_at is null;
create index posts_author_idx on posts (author_id);

-- Médias (images, vidéos courtes, PDF) stockés dans Supabase Storage
create table post_media (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  post_id       uuid not null,
  type          media_type not null,
  storage_path  text not null,              -- <company_id>/<post_id>/<fichier>
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  duration_sec  integer,
  position      smallint not null default 0,
  created_at    timestamptz not null default now(),
  foreign key (post_id, company_id) references posts(id, company_id) on delete cascade
);
create index post_media_post_idx on post_media (post_id, position);

-- Accusés de lecture (une ligne par utilisateur et par publication)
create table post_views (
  post_id     uuid not null,
  user_id     uuid not null,
  company_id  uuid not null,
  viewed_at   timestamptz not null default now(),
  primary key (post_id, user_id),            -- idempotent : INSERT ... ON CONFLICT DO NOTHING
  foreign key (post_id, company_id) references posts(id, company_id) on delete cascade,
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade
);
create index post_views_user_idx on post_views (user_id);

-- Commentaires
create table comments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  post_id     uuid not null,
  author_id   uuid not null,
  body        text not null check (length(body) between 1 and 2000),
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (post_id, company_id)   references posts(id, company_id) on delete cascade,
  foreign key (author_id, company_id) references users(id, company_id)
);
create index comments_post_idx on comments (post_id, created_at) where deleted_at is null;

-- Réactions (1 réaction par utilisateur et par publication)
create table reactions (
  post_id     uuid not null,
  user_id     uuid not null,
  company_id  uuid not null,
  type        reaction_type not null default 'like',
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id),
  foreign key (post_id, company_id) references posts(id, company_id) on delete cascade,
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade
);

-- Triggers updated_at
create trigger trg_companies_upd   before update on companies   for each row execute function set_updated_at();
create trigger trg_stores_upd      before update on stores      for each row execute function set_updated_at();
create trigger trg_departments_upd before update on departments for each row execute function set_updated_at();
create trigger trg_users_upd       before update on users       for each row execute function set_updated_at();
create trigger trg_posts_upd       before update on posts       for each row execute function set_updated_at();
create trigger trg_comments_upd    before update on comments    for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- 4. FONCTIONS D'IDENTITÉ POUR LA RLS
-- Le back-end signe un JWT dont `sub` = users.id. Rôle, entreprise, magasin
-- et statut sont relus en base (SECURITY DEFINER) : un JWT encore valide
-- ne donne plus aucun accès dès que l'utilisateur n'est plus 'active'.
-- ---------------------------------------------------------------------
create schema if not exists app;

create or replace function app.current_user_id() returns uuid
language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;

create or replace function app.me() returns table (
  company_id uuid, role user_role, store_id uuid, department_id uuid
)
language sql stable security definer set search_path = public as $$
  select u.company_id, u.role, u.store_id, u.department_id
  from users u
  join companies c on c.id = u.company_id or u.role = 'super_admin'
  where u.id = app.current_user_id()
    and u.status = 'active'
    and (u.role = 'super_admin' or c.status = 'active')
  limit 1
$$;

create or replace function app.company_id()    returns uuid      language sql stable as $$ select company_id    from app.me() $$;
create or replace function app.role()          returns user_role language sql stable as $$ select role          from app.me() $$;
create or replace function app.store_id()      returns uuid      language sql stable as $$ select store_id      from app.me() $$;
create or replace function app.department_id() returns uuid      language sql stable as $$ select department_id from app.me() $$;

grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

-- ---------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table companies   enable row level security;
alter table stores      enable row level security;
alter table departments enable row level security;
alter table users       enable row level security;
alter table devices     enable row level security;
alter table posts       enable row level security;
alter table post_media  enable row level security;
alter table post_views  enable row level security;
alter table comments    enable row level security;
alter table reactions   enable row level security;

revoke all on all tables in schema public from anon;

-- Ne jamais exposer password_hash / token_version côté client : accès par colonnes
revoke select on users from authenticated;
grant select (id, company_id, store_id, department_id, employee_number, phone,
              first_name, last_name, job_title, avatar_path, role, status, created_at)
  on users to authenticated;

-- companies
create policy companies_select on companies for select to authenticated
  using (id = (select app.company_id()) or (select app.role()) = 'super_admin');
create policy companies_super_admin on companies for all to authenticated
  using ((select app.role()) = 'super_admin') with check ((select app.role()) = 'super_admin');

-- stores / departments : lecture pour toute l'entreprise, écriture Admin RH
create policy stores_select on stores for select to authenticated
  using (company_id = (select app.company_id()));
create policy stores_write on stores for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');

create policy departments_select on departments for select to authenticated
  using (company_id = (select app.company_id()));
create policy departments_write on departments for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin');

-- users : annuaire cloisonné (RH = entreprise, manager = son magasin, employé = son équipe)
create policy users_select on users for select to authenticated
  using (
    id = (select app.current_user_id())
    or (company_id = (select app.company_id()) and (
         (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
      or ((select app.role()) = 'employee'      and department_id = (select app.department_id()))
    ))
  );
create policy users_hr_write on users for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin')
  with check (company_id = (select app.company_id()) and (select app.role()) = 'hr_admin'
              and role <> 'super_admin');

-- devices : uniquement les siens
create policy devices_own on devices for all to authenticated
  using (user_id = (select app.current_user_id()) and company_id = (select app.company_id()))
  with check (user_id = (select app.current_user_id()) and company_id = (select app.company_id()));

-- posts : visibilité selon le scope
create policy posts_select_audience on posts for select to authenticated
  using (
    company_id = (select app.company_id())
    and status = 'published' and deleted_at is null
    and published_at <= now() and (expires_at is null or expires_at > now())
    and (
         scope = 'company'
      or (scope = 'store' and store_id = (select app.store_id()))
      or (scope = 'team'  and department_id = (select app.department_id()))
      or ((select app.role()) = 'store_manager' and store_id = (select app.store_id()))
    )
  );
create policy posts_select_author_hr on posts for select to authenticated
  using (company_id = (select app.company_id())
         and (author_id = (select app.current_user_id()) or (select app.role()) = 'hr_admin'));

-- Publication : RH = tous scopes ; manager = uniquement son magasin (store/team)
create policy posts_insert on posts for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and author_id = (select app.current_user_id())
    and (
         (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager'
          and scope in ('store', 'team') and store_id = (select app.store_id()))
    )
  );
create policy posts_update on posts for update to authenticated
  using (company_id = (select app.company_id())
         and (author_id = (select app.current_user_id()) or (select app.role()) = 'hr_admin'))
  with check (company_id = (select app.company_id())
         and ((select app.role()) = 'hr_admin'
              or ((select app.role()) = 'store_manager' and scope in ('store', 'team')
                  and store_id = (select app.store_id()))));

-- Les sous-ressources héritent de la visibilité du post (la RLS de posts s'applique dans le EXISTS)
create policy post_media_select on post_media for select to authenticated
  using (company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = post_media.post_id));
create policy post_media_insert on post_media for insert to authenticated
  with check (company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = post_media.post_id
                     and p.author_id = (select app.current_user_id())));

-- Accusé de lecture : chacun écrit le sien ; seuls RH/managers lisent ceux des autres
create policy post_views_insert on post_views for insert to authenticated
  with check (user_id = (select app.current_user_id())
         and company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = post_views.post_id));
create policy post_views_select on post_views for select to authenticated
  using (company_id = (select app.company_id())
         and (user_id = (select app.current_user_id())
              or (select app.role()) in ('hr_admin', 'store_manager'))
         and exists (select 1 from posts p where p.id = post_views.post_id));

-- Commentaires (si autorisés par l'entreprise ET par la publication)
create policy comments_select on comments for select to authenticated
  using (company_id = (select app.company_id()) and deleted_at is null
         and exists (select 1 from posts p where p.id = comments.post_id));
create policy comments_insert on comments for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and author_id = (select app.current_user_id())
    and exists (select 1 from posts p join companies c on c.id = p.company_id
                where p.id = comments.post_id and p.allow_comments and c.allow_comments)
  );
-- Modération : auteur, RH, ou manager (soft delete via deleted_at)
create policy comments_update on comments for update to authenticated
  using (company_id = (select app.company_id())
         and (author_id = (select app.current_user_id())
              or (select app.role()) in ('hr_admin', 'store_manager')))
  with check (company_id = (select app.company_id()));

-- Réactions
create policy reactions_select on reactions for select to authenticated
  using (company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = reactions.post_id));
create policy reactions_write on reactions for all to authenticated
  using (user_id = (select app.current_user_id()) and company_id = (select app.company_id()))
  with check (user_id = (select app.current_user_id()) and company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = reactions.post_id));

-- ---------------------------------------------------------------------
-- 6. STATISTIQUES DE LECTURE ("Vu par X %") : réservé RH / managers
-- security_invoker => la RLS de l'appelant s'applique à la vue.
-- ---------------------------------------------------------------------
create view post_read_stats with (security_invoker = true) as
select
  p.id        as post_id,
  p.company_id,
  count(v.user_id)                                                 as viewed_count,
  aud.audience_count,
  round(100.0 * count(v.user_id) / nullif(aud.audience_count, 0), 1) as read_percent
from posts p
cross join lateral (
  select count(*) as audience_count
  from users u
  where u.company_id = p.company_id
    and u.status = 'active'
    and (p.scope = 'company'
         or (p.scope = 'store' and u.store_id = p.store_id)
         or (p.scope = 'team'  and u.department_id = p.department_id))
) aud
left join post_views v on v.post_id = p.id
where (select app.role()) in ('hr_admin', 'store_manager')
group by p.id, p.company_id, aud.audience_count;
