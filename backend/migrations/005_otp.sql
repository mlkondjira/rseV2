-- =====================================================================
-- 005 : connexion par téléphone + code à usage unique (OTP) envoyé par WhatsApp ou SMS
-- =====================================================================
create table otp_codes (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  user_id     uuid not null,
  channel     text not null check (channel in ('whatsapp', 'sms')),
  code_hash   text not null,                 -- HMAC du code avec un secret serveur : jamais le code en clair
  attempts    smallint not null default 0,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now(),
  foreign key (user_id, company_id) references users(id, company_id) on delete cascade
);
create index otp_codes_user_idx        on otp_codes (user_id, created_at desc);
create index otp_codes_company_day_idx on otp_codes (company_id, created_at);

-- Back-end uniquement : RLS activée sans aucune policy, aucun accès client.
alter table otp_codes enable row level security;
revoke all on otp_codes from anon, authenticated;

-- Vérification ATOMIQUE (verrou de ligne) : impossible de contourner la limite d'essais
-- en envoyant 100 tentatives en parallèle.
-- Retour : 'ok' | 'invalid' | 'expired' | 'locked' | 'none'
create or replace function otp_verify(p_user uuid, p_code_hash text) returns text
language plpgsql as $$
declare r otp_codes%rowtype;
begin
  select * into r from otp_codes
   where user_id = p_user and consumed_at is null
   order by created_at desc limit 1
   for update;
  if not found then return 'none'; end if;

  if r.expires_at < now() then
    update otp_codes set consumed_at = now() where id = r.id;
    return 'expired';
  end if;
  if r.attempts >= 5 then return 'locked'; end if;

  update otp_codes set attempts = attempts + 1 where id = r.id;
  if r.code_hash = p_code_hash then
    update otp_codes set consumed_at = now() where id = r.id;   -- usage unique
    return 'ok';
  end if;
  if r.attempts + 1 >= 5 then
    update otp_codes set consumed_at = now() where id = r.id;   -- code grillé après 5 erreurs
    return 'locked';
  end if;
  return 'invalid';
end $$;
revoke all on function otp_verify(uuid, text) from public, anon, authenticated;
grant execute on function otp_verify(uuid, text) to service_role;

-- Ménage à planifier (pg_cron) : delete from otp_codes where created_at < now() - interval '7 days';
