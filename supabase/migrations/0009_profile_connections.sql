set search_path = public, extensions;

-- Connection counts for a profile page. Connection rows are private to their two members,
-- so this exposes only the total, how many you share, and a few faces (shared ones first).
create or replace function public.profile_connections(p_profile text) returns jsonb
language sql stable security definer set search_path = public as $$
  with theirs as (select public.connected_ids(p_profile) as id),
  mine as (select public.connected_ids(public.my_profile_id()) as id)
  select jsonb_build_object(
    'total', (select count(*) from theirs),
    'mutual', (select count(*) from theirs where id in (select id from mine)),
    'preview', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'avatar_url', x.avatar_url, 'kind', x.kind) order by x.shared desc, x.name)
      from (
        select p.id, p.name, p.avatar_url, p.kind, (p.id in (select id from mine)) as shared
        from theirs t join public.profiles p on p.id = t.id
        order by shared desc, p.name limit 5
      ) x
    ), '[]'::jsonb)
  )
  where public.my_profile_id() is not null;
$$;
revoke execute on function public.profile_connections(text) from public, anon;
grant execute on function public.profile_connections(text) to authenticated;
