-- =====================================================================
-- 009 : Sondages éclair terrain (Micro-Polls)
-- Permet aux managers et aux RH d'ajouter une question à choix multiples
-- aux publications pour des votes instantanés en rayon / magasin.
-- =====================================================================

create table if not exists polls (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  post_id         uuid not null unique,
  question        text not null check (length(question) between 3 and 250),
  expires_at      timestamptz,
  created_at      timestamptz not null default now(),

  unique (id, company_id),
  foreign key (post_id, company_id) references posts(id, company_id) on delete cascade
);

create table if not exists poll_options (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  poll_id         uuid not null,
  label           text not null check (length(label) between 1 and 120),
  position        integer not null default 0,
  created_at      timestamptz not null default now(),

  unique (id, company_id),
  foreign key (poll_id, company_id) references polls(id, company_id) on delete cascade,
  unique (poll_id, position)
);

create table if not exists poll_votes (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  poll_id         uuid not null,
  option_id       uuid not null,
  user_id         uuid not null,
  created_at      timestamptz not null default now(),

  unique (poll_id, user_id),
  foreign key (poll_id, company_id)   references polls(id, company_id) on delete cascade,
  foreign key (option_id, company_id) references poll_options(id, company_id) on delete cascade,
  foreign key (user_id, company_id)   references users(id, company_id) on delete cascade
);

-- Index pour les perfs
create index if not exists polls_post_idx on polls (post_id);
create index if not exists poll_options_poll_idx on poll_options (poll_id, position);
create index if not exists poll_votes_poll_idx on poll_votes (poll_id);
create index if not exists poll_votes_option_idx on poll_votes (option_id);
create index if not exists poll_votes_user_idx on poll_votes (user_id);

-- RLS
alter table polls enable row level security;
alter table poll_options enable row level security;
alter table poll_votes enable row level security;

revoke all on polls from anon;
revoke all on poll_options from anon;
revoke all on poll_votes from anon;

-- Lecture libre pour tout salarié authentifié de la même entreprise
create policy polls_select on polls for select to authenticated
  using (company_id = (select app.company_id()));

create policy poll_options_select on poll_options for select to authenticated
  using (company_id = (select app.company_id()));

create policy poll_votes_select on poll_votes for select to authenticated
  using (company_id = (select app.company_id()));

-- Vote : un salarié authentifié ne peut voter qu'en son propre nom
create policy poll_votes_insert on poll_votes for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and user_id = (select app.current_user_id())
  );
