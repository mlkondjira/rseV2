-- =====================================================================
-- 014 : refresh tokens rotatifs (avec détection de réutilisation)
-- =====================================================================
create table if not exists public.refresh_tokens (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  user_id          uuid not null,
  token_hash       text not null unique,        -- SHA-256 hex du jeton : jamais stocké en clair
  token_version    integer not null,
  expires_at       timestamptz not null,
  revoked_at       timestamptz,
  replaced_by_hash text,
  ip               text,
  user_agent       text,
  created_at       timestamptz not null default now(),
  foreign key (user_id, company_id) references public.users(id, company_id) on delete cascade
);

create index if not exists refresh_tokens_user_active_idx
  on public.refresh_tokens (user_id, revoked_at)
  where revoked_at is null;

create index if not exists refresh_tokens_expires_idx
  on public.refresh_tokens (expires_at);

-- Backend uniquement : RLS activée sans policy, aucun accès client.
alter table public.refresh_tokens enable row level security;
revoke all on public.refresh_tokens from anon, authenticated;
