-- =====================================================================
-- 003 : audience des notifications push
-- Renvoie les jetons FCM des appareils des utilisateurs ACTIFS qui doivent recevoir une publication.
-- Appelée uniquement par le back-end (service_role).
-- =====================================================================
create or replace function audience_device_tokens(
  p_company uuid,
  p_scope post_scope,
  p_store uuid,
  p_department uuid,
  p_exclude_user uuid        -- l'auteur ne reçoit pas sa propre notification
)
returns table (fcm_token text)
language sql stable
as $$
  select d.fcm_token
  from devices d
  join users u on u.id = d.user_id and u.company_id = d.company_id
  where d.company_id = p_company
    and u.status = 'active'
    and u.id <> p_exclude_user
    and (
         p_scope = 'company'
      or (p_scope = 'store' and u.store_id = p_store)
      -- Rayon : les membres du rayon + le manager du magasin (il voit tous les posts de son magasin)
      or (p_scope = 'team' and (u.department_id = p_department
                                or (u.role = 'store_manager' and u.store_id = p_store)))
    )
  order by d.id               -- ordre stable : indispensable pour paginer le résultat
$$;

revoke all on function audience_device_tokens(uuid, post_scope, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function audience_device_tokens(uuid, post_scope, uuid, uuid, uuid) to service_role;
