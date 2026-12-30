-- =====================================================================
-- 012 : Cloisonnement par rayon et décision atomique des permutations
-- =====================================================================

-- Les rôles par rayon utilisent déjà users.department_id. Ces politiques
-- doivent reproduire les contrôles de l'API pour tout accès SQL direct.

drop policy if exists users_select on users;
create policy users_select on users for select to authenticated
  using (
    id = (select app.current_user_id())
    or (company_id = (select app.company_id()) and (
         (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager'
          and store_id = (select app.store_id())
          and ((select app.department_id()) is null or department_id = (select app.department_id())))
      or ((select app.role()) = 'employee' and department_id = (select app.department_id()))
    ))
  );

drop policy if exists posts_select_audience on posts;
create policy posts_select_audience on posts for select to authenticated
  using (
    company_id = (select app.company_id())
    and status = 'published' and deleted_at is null
    and published_at <= now() and (expires_at is null or expires_at > now())
    and (
         scope = 'company'
      or (scope = 'store' and store_id = (select app.store_id()))
      or (scope = 'team' and department_id = (select app.department_id()))
      or ((select app.role()) = 'store_manager'
          and (select app.department_id()) is null
          and scope = 'team' and store_id = (select app.store_id()))
    )
  );

drop policy if exists posts_insert on posts;
create policy posts_insert on posts for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and author_id = (select app.current_user_id())
    and (
      (select app.role()) = 'hr_admin'
      or ((select app.role()) = 'store_manager'
          and store_id = (select app.store_id())
          and (
            ((select app.department_id()) is null and scope in ('store', 'team'))
            or (scope = 'team' and department_id = (select app.department_id()))
          ))
    )
  );

drop policy if exists posts_update on posts;
create policy posts_update on posts for update to authenticated
  using (
    company_id = (select app.company_id())
    and ((select app.role()) = 'hr_admin' or (
      (select app.role()) = 'store_manager'
      and author_id = (select app.current_user_id())
      and store_id = (select app.store_id())
      and (((select app.department_id()) is null and scope in ('store', 'team'))
        or (scope = 'team' and department_id = (select app.department_id())))
    ))
  )
  with check (
    company_id = (select app.company_id())
    and ((select app.role()) = 'hr_admin' or (
      (select app.role()) = 'store_manager'
      and author_id = (select app.current_user_id())
      and store_id = (select app.store_id())
      and (((select app.department_id()) is null and scope in ('store', 'team'))
        or (scope = 'team' and department_id = (select app.department_id())))
    ))
  );

drop policy if exists schedules_select_staff on schedules;
create policy schedules_select_staff on schedules for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager'
        and store_id = (select app.store_id())
        and ((select app.department_id()) is null or department_id is null or department_id = (select app.department_id())))
  ));

drop policy if exists schedules_write_manager on schedules;
create policy schedules_write_manager on schedules for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and store_id = (select app.store_id())
         and ((select app.department_id()) is null or department_id = (select app.department_id())))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and store_id = (select app.store_id())
         and ((select app.department_id()) is null or department_id = (select app.department_id())));

drop policy if exists absences_select_employee on absences;
create policy absences_select_employee on absences for select to authenticated
  using (company_id = (select app.company_id()) and (
       user_id = (select app.current_user_id())
    or (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id())
        and ((select app.department_id()) is null or department_id = (select app.department_id())))
  ));

drop policy if exists absences_update_managers on absences;
create policy absences_update_managers on absences for update to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id())
        and ((select app.department_id()) is null or department_id = (select app.department_id())))
  ))
  with check (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id())
        and ((select app.department_id()) is null or department_id = (select app.department_id())))
  ));

drop policy if exists shifts_select on shifts;
create policy shifts_select on shifts for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and store_id = (select app.store_id())
        and ((select app.department_id()) is null or department_id = (select app.department_id())))
    or user_id = (select app.current_user_id())
    or (store_id = (select app.store_id()) and (department_id is null or department_id = (select app.department_id())))
  ));

drop policy if exists shifts_manage_manager on shifts;
create policy shifts_manage_manager on shifts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and store_id = (select app.store_id())
         and ((select app.department_id()) is null or department_id = (select app.department_id())))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and store_id = (select app.store_id())
         and ((select app.department_id()) is null or department_id = (select app.department_id())));

drop policy if exists shift_swaps_select on shift_swaps;
create policy shift_swaps_select on shift_swaps for select to authenticated
  using (company_id = (select app.company_id()) and (
       (select app.role()) = 'hr_admin'
    or requester_id = (select app.current_user_id())
    or target_user_id = (select app.current_user_id())
    or ((select app.role()) = 'store_manager' and exists (
      select 1 from shifts rs where rs.id = shift_swaps.requester_shift_id
        and rs.company_id = shift_swaps.company_id and rs.store_id = (select app.store_id())
        and ((select app.department_id()) is null or rs.department_id = (select app.department_id()))
        and (shift_swaps.target_shift_id is null or exists (
          select 1 from shifts ts where ts.id = shift_swaps.target_shift_id
            and ts.company_id = shift_swaps.company_id and ts.store_id = rs.store_id
            and ((select app.department_id()) is null or ts.department_id = (select app.department_id()))
        ))
    ))
    or ((select app.role()) = 'employee' and status = 'pending_peer' and target_user_id is null
        and exists (
          select 1 from shifts rs where rs.id = shift_swaps.requester_shift_id
            and rs.company_id = shift_swaps.company_id and rs.store_id = (select app.store_id())
            and rs.department_id = (select app.department_id())
        ))
  ));

drop policy if exists shift_swaps_insert on shift_swaps;
create policy shift_swaps_insert on shift_swaps for insert to authenticated
  with check (
    company_id = (select app.company_id())
    and (select app.role()) = 'employee'
    and status = 'pending_peer' and manager_id is null and decided_at is null
    and requester_id = (select app.current_user_id())
    and exists (
      select 1 from shifts rs where rs.id = shift_swaps.requester_shift_id
        and rs.company_id = shift_swaps.company_id and rs.user_id = (select app.current_user_id())
        and rs.store_id = (select app.store_id()) and rs.department_id = (select app.department_id())
    )
    and (target_user_id is null or exists (
      select 1 from users tu where tu.id = shift_swaps.target_user_id
        and tu.company_id = shift_swaps.company_id and tu.status = 'active'
        and tu.store_id = (select app.store_id()) and tu.department_id = (select app.department_id())
    ))
    and (target_shift_id is null or exists (
      select 1 from shifts ts where ts.id = shift_swaps.target_shift_id
        and ts.company_id = shift_swaps.company_id and ts.user_id = shift_swaps.target_user_id
        and ts.store_id = (select app.store_id()) and ts.department_id = (select app.department_id())
    ))
  );

drop policy if exists emergency_contacts_select on emergency_contacts;
create policy emergency_contacts_select on emergency_contacts for select to authenticated
  using (company_id = (select app.company_id()) and (
       store_id is null
    or store_id = (select app.store_id())
    or (select app.role()) = 'hr_admin'
  ));

drop policy if exists emergency_contacts_write_manager on emergency_contacts;
create policy emergency_contacts_write_manager on emergency_contacts for all to authenticated
  using (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and (select app.department_id()) is null and store_id = (select app.store_id()))
  with check (company_id = (select app.company_id()) and (select app.role()) = 'store_manager'
         and (select app.department_id()) is null and store_id = (select app.store_id()));

drop policy if exists post_ack_select on post_acknowledgements;
create policy post_ack_select on post_acknowledgements for select to authenticated
  using (company_id = (select app.company_id()) and (
       user_id = (select app.current_user_id())
    or (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and exists (
      select 1 from posts p join users u on u.id = post_acknowledgements.user_id
        and u.company_id = post_acknowledgements.company_id
      where p.id = post_acknowledgements.post_id
        and p.store_id = (select app.store_id())
        and ((select app.department_id()) is null or (
          u.department_id = (select app.department_id())
          and (p.scope <> 'team' or p.department_id = (select app.department_id()))
        ))
    ))
  ));

drop policy if exists post_views_select on post_views;
create policy post_views_select on post_views for select to authenticated
  using (company_id = (select app.company_id()) and (
       user_id = (select app.current_user_id())
    or (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and exists (
      select 1 from posts p join users u on u.id = post_views.user_id and u.company_id = post_views.company_id
       where p.id = post_views.post_id
         and ((select app.department_id()) is null or u.department_id = (select app.department_id()))
    ))
  ));

drop policy if exists comments_update on comments;
create policy comments_update on comments for update to authenticated
  using (company_id = (select app.company_id()) and (
       author_id = (select app.current_user_id())
    or (select app.role()) = 'hr_admin'
    or ((select app.role()) = 'store_manager' and exists (
      select 1 from users au
      left join posts p on p.id = comments.post_id
      where au.id = comments.author_id and au.company_id = comments.company_id
        and (
          (au.store_id = (select app.store_id())
            and ((select app.department_id()) is null or au.department_id = (select app.department_id())))
          or (p.store_id = (select app.store_id())
            and ((select app.department_id()) is null or p.department_id = (select app.department_id())))
        )
    ))
  ))
  with check (company_id = (select app.company_id()));

-- Le contrôle API donne un message compréhensible ; ce trigger protège aussi
-- contre deux créations/modifications simultanées du même salarié.
create or replace function public.prevent_shift_overlap() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('app.shift_swap_atomic', true), '') = 'on' then
    return new;
  end if;

  perform 1 from users where id = new.user_id and company_id = new.company_id for update;
  if exists (
    select 1 from shifts s
     where s.company_id = new.company_id and s.user_id = new.user_id and s.date = new.date
       and s.id <> new.id and s.start_time < new.end_time and s.end_time > new.start_time
  ) then
    raise exception using errcode = '23P01', constraint = 'shifts_no_user_overlap',
      message = 'Cet employé a déjà un créneau qui chevauche ces horaires.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_shifts_no_overlap on shifts;
create trigger trg_shifts_no_overlap
  before insert or update of user_id, date, start_time, end_time on shifts
  for each row execute function public.prevent_shift_overlap();

drop policy if exists polls_select on polls;
create policy polls_select on polls for select to authenticated
  using (company_id = (select app.company_id())
         and exists (select 1 from posts p where p.id = polls.post_id));

drop policy if exists poll_options_select on poll_options;
create policy poll_options_select on poll_options for select to authenticated
  using (company_id = (select app.company_id())
         and exists (select 1 from polls pl join posts p on p.id = pl.post_id
                     where pl.id = poll_options.poll_id));

drop policy if exists poll_votes_select on poll_votes;
create policy poll_votes_select on poll_votes for select to authenticated
  using (company_id = (select app.company_id())
         and (user_id = (select app.current_user_id()) or (select app.role()) = 'hr_admin'
           or ((select app.role()) = 'store_manager'
             and ((select app.department_id()) is null or exists (
               select 1 from users u where u.id = poll_votes.user_id and u.company_id = poll_votes.company_id
                 and u.department_id = (select app.department_id())
             ))))
         and exists (select 1 from polls pl join posts p on p.id = pl.post_id
                     where pl.id = poll_votes.poll_id));

-- L'échange final est une seule transaction SQL : les deux shifts et le statut
-- ne peuvent plus se retrouver partiellement mis à jour après une interruption.
create or replace function public.decide_shift_swap_atomic(
  p_company_id uuid,
  p_swap_id uuid,
  p_manager_id uuid,
  p_decision text,
  p_manager_comment text
) returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_swap shift_swaps%rowtype;
  v_manager users%rowtype;
  v_requester_shift shifts%rowtype;
  v_target_shift shifts%rowtype;
  v_requester users%rowtype;
  v_target users%rowtype;
  v_overlap boolean;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception using errcode = 'P0001', message = 'Décision de permutation invalide.';
  end if;

  select * into v_swap from shift_swaps
   where id = p_swap_id and company_id = p_company_id for update;
  if not found or v_swap.status <> 'pending_manager' then
    raise exception using errcode = 'P0001', message = 'Cette demande n’est plus en attente de validation.';
  end if;

  select * into v_manager from users
   where id = p_manager_id and company_id = p_company_id and status = 'active' for share;
  if not found or v_manager.role <> 'store_manager' or v_manager.store_id is null then
    raise exception using errcode = 'P0001', message = 'Seul un manager actif peut traiter cette demande.';
  end if;

  if v_swap.target_shift_id is null then
    perform 1 from shifts where company_id = p_company_id and id = v_swap.requester_shift_id for update;
  else
    perform 1 from shifts where company_id = p_company_id
      and id in (v_swap.requester_shift_id, v_swap.target_shift_id) order by id for update;
  end if;
  select * into v_requester_shift from shifts
   where id = v_swap.requester_shift_id and company_id = p_company_id;
  if not found or v_requester_shift.store_id is distinct from v_manager.store_id
     or (v_manager.department_id is not null and v_requester_shift.department_id is distinct from v_manager.department_id) then
    raise exception using errcode = 'P0001', message = 'Vous ne gérez pas le rayon de cette demande.';
  end if;

  if p_decision = 'approved' then
    if v_swap.target_shift_id is null or v_swap.target_user_id is null then
      raise exception using errcode = 'P0001', message = 'La demande ne contient pas les deux créneaux requis.';
    end if;

    select * into v_target_shift from shifts
     where id = v_swap.target_shift_id and company_id = p_company_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'Le créneau proposé est introuvable.';
    end if;

    perform 1 from users
     where company_id = p_company_id and id in (v_swap.requester_id, v_swap.target_user_id)
     order by id for update;
    select * into v_requester from users where id = v_swap.requester_id and company_id = p_company_id;
    select * into v_target from users where id = v_swap.target_user_id and company_id = p_company_id;

    if v_requester.id is null or v_target.id is null
       or v_requester.status <> 'active' or v_target.status <> 'active'
       or v_requester_shift.user_id <> v_swap.requester_id
       or v_target_shift.user_id <> v_swap.target_user_id
       or v_target_shift.store_id is distinct from v_requester_shift.store_id
       or v_requester.department_id is null
       or v_requester.department_id is distinct from v_target.department_id
       or v_requester_shift.department_id is distinct from v_requester.department_id
       or v_target_shift.department_id is distinct from v_requester.department_id then
      raise exception using errcode = 'P0001', message = 'Une permutation n’est valide qu’entre deux employés et deux créneaux du même rayon.';
    end if;
    if v_requester_shift.date < current_date or v_target_shift.date < current_date then
      raise exception using errcode = 'P0001', message = 'Un créneau passé ne peut pas être permuté.';
    end if;
    if date_trunc('week', v_requester_shift.date::timestamp) <> date_trunc('week', v_target_shift.date::timestamp) then
      raise exception using errcode = 'P0001', message = 'Les deux créneaux doivent être dans la même semaine.';
    end if;

    select exists (
      select 1 from shifts s
       where s.company_id = p_company_id and s.user_id = v_swap.requester_id
         and s.date = v_target_shift.date
         and s.id not in (v_swap.requester_shift_id, v_swap.target_shift_id)
         and s.start_time < v_target_shift.end_time and s.end_time > v_target_shift.start_time
      union all
      select 1 from shifts s
       where s.company_id = p_company_id and s.user_id = v_swap.target_user_id
         and s.date = v_requester_shift.date
         and s.id not in (v_swap.requester_shift_id, v_swap.target_shift_id)
         and s.start_time < v_requester_shift.end_time and s.end_time > v_requester_shift.start_time
    ) into v_overlap;
    if v_overlap then
      raise exception using errcode = 'P0001', message = 'L’échange créerait un chevauchement avec un autre créneau.';
    end if;

    perform set_config('app.shift_swap_atomic', 'on', true);
    update shifts set user_id = v_swap.target_user_id, is_modified = true
     where id = v_swap.requester_shift_id and company_id = p_company_id and user_id = v_swap.requester_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'Le premier créneau a changé. Actualisez le planning.';
    end if;
    update shifts set user_id = v_swap.requester_id, is_modified = true
     where id = v_swap.target_shift_id and company_id = p_company_id and user_id = v_swap.target_user_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'Le second créneau a changé. Actualisez le planning.';
    end if;
  end if;

  update shift_swaps set status = p_decision::shift_swap_status,
    manager_id = p_manager_id, manager_comment = nullif(p_manager_comment, ''), decided_at = now()
   where id = p_swap_id and company_id = p_company_id;
end;
$$;

revoke all on function public.decide_shift_swap_atomic(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_shift_swap_atomic(uuid, uuid, uuid, text, text) to service_role;
