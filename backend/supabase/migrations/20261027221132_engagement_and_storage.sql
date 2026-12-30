-- =====================================================================
-- 002 : compteurs d'engagement (réactions / commentaires) + bucket de médias
-- =====================================================================

-- Agrège réactions, ma réaction et nb de commentaires pour une liste de posts, en UN appel.
-- (évite de rapatrier des milliers de lignes de `reactions` côté Node)
-- Appelée uniquement par le back-end (service_role) : le company_id est imposé par l'appelant.
create or replace function post_engagement(p_company uuid, p_user uuid, p_post_ids uuid[])
returns table (post_id uuid, reaction_counts jsonb, my_reaction reaction_type, comment_count bigint)
language sql stable
as $$
  select
    p.id,
    coalesce((
      select jsonb_object_agg(t.type::text, t.n)
      from (select r.type, count(*) as n
            from reactions r
            where r.post_id = p.id and r.company_id = p_company
            group by r.type) t
    ), '{}'::jsonb),
    (select r.type from reactions r
      where r.post_id = p.id and r.user_id = p_user and r.company_id = p_company),
    (select count(*) from comments c
      where c.post_id = p.id and c.company_id = p_company and c.deleted_at is null)
  from posts p
  where p.company_id = p_company and p.id = any (p_post_ids)
$$;

revoke all on function post_engagement(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function post_engagement(uuid, uuid, uuid[]) to service_role;

-- Bucket PRIVÉ : aucune policy => aucun accès direct client ; tout passe par des URL signées émises par l'API.
-- La limite de taille et les types MIME sont imposés par Supabase Storage lui-même.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-media', 'post-media', false, 52428800,   -- 50 Mo
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
