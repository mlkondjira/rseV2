-- =====================================================================
-- 013 : incrément atomique du compteur d'échecs de connexion (anti brute-force)
-- =====================================================================
-- Évite toute race condition lors de requêtes parallèles sur un même compte :
-- le compteur failed_login_attempts et locked_until sont mis à jour sous verrou de ligne.
create or replace function public.record_failed_login(
  p_user_id uuid,
  p_max_attempts integer default 5,
  p_lock_minutes integer default 15
)
returns table (failed_attempts integer, is_locked boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_lock boolean;
begin
  update public.users
     set failed_login_attempts = case
           when failed_login_attempts + 1 >= p_max_attempts then 0
           else failed_login_attempts + 1
         end,
         locked_until = case
           when failed_login_attempts + 1 >= p_max_attempts
             then now() + make_interval(mins => p_lock_minutes)
           else locked_until
         end
   where id = p_user_id
  returning failed_login_attempts,
            (locked_until is not null and locked_until > now())
       into v_attempts, v_lock;

  if not found then
    return;
  end if;

  if v_lock then
    return query select p_max_attempts, true;
  else
    return query select v_attempts, false;
  end if;
end $$;

revoke all on function public.record_failed_login(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.record_failed_login(uuid, integer, integer) to service_role;
