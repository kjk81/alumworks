set search_path = public, extensions;

-- A few attendee faces per event, keyed by event id, for lists that don't come from upcoming_events.
-- The viewer is left out: the UI draws them as a "You" seat.
create or replace function public.event_faces(p_events text[], p_preview integer default 5) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(e.id, coalesce(f.faces, '[]'::jsonb)), '{}'::jsonb)
  from public.events e
  left join lateral (
    select jsonb_agg(jsonb_build_object('id', x.profile_id, 'name', x.name, 'avatar_url', x.avatar_url, 'kind', x.kind) order by x.created_at) as faces
    from (
      select a.profile_id, a.created_at, p.name, p.avatar_url, p.kind
      from public.event_attendees a join public.profiles p on p.id = a.profile_id
      where a.event_id = e.id and a.status = 'going' and a.profile_id is distinct from public.my_profile_id()
      order by a.created_at limit greatest(coalesce(p_preview, 5), 0)
    ) x
  ) f on true
  where e.id = any(p_events) and public.my_profile_id() is not null and public.can_see_event(e.id);
$$;
revoke execute on function public.event_faces(text[], integer) from public, anon;
grant execute on function public.event_faces(text[], integer) to authenticated;

-- Everyone going to any of a set of events, counted once: the totals and faces share one source,
-- so going = alumni + students + official accounts.
create or replace function public.events_attendance(p_events text[], p_preview integer default 7) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select public.my_profile_id() as id),
  conn as (select public.connected_ids((select id from me)) as pid),
  att as (
    select distinct on (a.profile_id) a.profile_id, a.created_at, p.name, p.avatar_url, p.kind
    from public.event_attendees a join public.profiles p on p.id = a.profile_id
    where a.event_id = any(p_events) and a.status = 'going' and public.can_see_event(a.event_id)
    order by a.profile_id, a.created_at
  )
  select jsonb_build_object(
    'going', (select count(*) from att),
    'alumni', (select count(*) from att where kind = 'alumni'),
    'students', (select count(*) from att where kind = 'student'),
    'me', exists (select 1 from att where profile_id = (select id from me)),
    'preview', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.profile_id, 'name', x.name, 'avatar_url', x.avatar_url, 'kind', x.kind) order by x.is_conn desc, x.created_at)
      from (
        select att.*, att.profile_id in (select pid from conn) as is_conn from att
        where att.profile_id is distinct from (select id from me)
        order by is_conn desc, att.created_at limit greatest(coalesce(p_preview, 7), 0)
      ) x
    ), '[]'::jsonb)
  )
  where (select id from me) is not null;
$$;
revoke execute on function public.events_attendance(text[], integer) from public, anon;
grant execute on function public.events_attendance(text[], integer) to authenticated;
