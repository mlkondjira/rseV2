-- =====================================================================
-- 008 : Accusés de réception formels et consignes obligatoires
-- Permet aux RH et managers d'exiger un "Lu et approuvé" sur les notes
-- de service et consignes de sécurité, avec suivi de conformité légale.
-- =====================================================================

alter table posts add column if not exists requires_acknowledgement boolean not null default false;

create table if not exists post_acknowledgements (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  post_id         uuid not null,
  user_id         uuid not null,
  acknowledged_at timestamptz not null default now(),

  unique (post_id, user_id),
  foreign key (post_id, company_id) references posts(id, company_id) on delete cascade,
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade
);

create index if not exists post_ack_post_idx on post_acknowledgements (post_id);
create index if not exists post_ack_user_idx on post_acknowledgements (user_id);
create index if not exists posts_ack_required_idx on posts (company_id, requires_acknowledgement) where requires_acknowledgement = true;

alter table post_acknowledgements enable row level security;
revoke all on post_acknowledgements from anon;

create policy post_ack_select on post_acknowledgements for select to authenticated
  using (company_id = (select app.company_id()));

create policy post_ack_insert on post_acknowledgements for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and user_id = (select app.current_user_id())
  );
