-- Discovery read API: directory search, unified search, map pins, "who's going", suggestions, recommendations.
-- Invoker functions rely on RLS; definer functions (suggest/recommend/proof) filter explicitly for the caller.
set search_path = public, extensions;

-- People clusters per city (no individual pins, for privacy) plus what's happening there.
create or replace view public.city_stats with (security_invoker = true) as
select c.code, c.name, c.lat, c.lon, c.tz,
  count(p.id) filter (where p.kind = 'alumni')::int as alumni,
  count(p.id) filter (where p.kind = 'student')::int as students,
  (select count(*)::int from public.events e where e.city = c.code and e.starts_at > now() and e.cancelled_at is null) as upcoming_events,
  (select count(*)::int from public.groups g where g.city = c.code) as groups
from public.cities c
left join public.profiles p on p.city = c.code and p.discoverable
group by c.code;

-- ---------- directory ----------
create or replace function public.search_people(
  p_q text default null,
  p_kinds text[] default null,
  p_cities text[] default null,
  p_colleges text[] default null,
  p_majors text[] default null,
  p_companies text[] default null,
  p_job text default null,
  p_interests text[] default null,
  p_open_to text[] default null,
  p_grad_year_min integer default null,
  p_grad_year_max integer default null,
  p_near_lat double precision default null,
  p_near_lng double precision default null,
  p_radius_km double precision default null,
  p_sort text default 'relevance', -- relevance | name | grad_year | distance
  p_lim integer default 30,
  p_off integer default 0
) returns table (
  id text, name text, kind text, headline text, job_title text, company text, city text, college text, major text,
  grad_year integer, avatar_url text, interests text[], open_to text[], shared_interests integer, distance_km double precision,
  rank real
)
language sql stable set search_path = public, extensions as $$
  with me as (
    select coalesce((select id from public.profiles where user_id = auth.uid()), '') as id,
           coalesce((select interests from public.profiles where user_id = auth.uid()), '{}') as interests
  ),
  q as (select nullif(btrim(coalesce(p_q, '')), '') as text),
  base as (
    select p.*, c.geog as city_geog,
      public.overlap_count(p.interests, me.interests) as shared,
      case when q.text is null then 0
           else ts_rank(p.search, websearch_to_tsquery('english', q.text)) + similarity(p.name, q.text) end as r
    from public.profiles p
    cross join me cross join q
    left join public.cities c on c.code = p.city
    where p.discoverable and p.kind <> 'official' and p.id <> me.id
      and (q.text is null or p.search @@ websearch_to_tsquery('english', q.text) or p.name % q.text or p.company ilike '%' || q.text || '%'
           -- one-word typos ('Pryia') are too short for trigrams against the full name
           or (length(q.text) >= 4 and exists (select 1 from regexp_split_to_table(lower(p.name), '\s+') n
                                               where length(n) >= 4 and levenshtein_less_equal(n, lower(q.text), 2) <= 2)))
      and (coalesce(cardinality(p_kinds), 0) = 0 or p.kind = any (p_kinds))
      and (coalesce(cardinality(p_cities), 0) = 0 or p.city = any (p_cities))
      and (coalesce(cardinality(p_colleges), 0) = 0 or p.college = any (p_colleges))
      and (coalesce(cardinality(p_majors), 0) = 0 or exists (select 1 from unnest(p_majors) m where p.major ilike m))
      and (coalesce(cardinality(p_companies), 0) = 0 or exists (select 1 from unnest(p_companies) co where p.company ilike co))
      and (p_job is null or p.job_title ilike '%' || p_job || '%' or p.headline ilike '%' || p_job || '%')
      and (coalesce(cardinality(p_interests), 0) = 0 or p.interests && p_interests)
      and (coalesce(cardinality(p_open_to), 0) = 0 or p.open_to && p_open_to)
      and (p_grad_year_min is null or p.grad_year >= p_grad_year_min)
      and (p_grad_year_max is null or p.grad_year <= p_grad_year_max)
      and (p_radius_km is null or p_near_lat is null
           or st_dwithin(c.geog, public.geo_point(p_near_lat, p_near_lng), p_radius_km * 1000))
  )
  select b.id, b.name, b.kind, b.headline, b.job_title, b.company, b.city, b.college, b.major, b.grad_year, b.avatar_url,
         b.interests, b.open_to, b.shared,
         case when p_near_lat is not null then st_distance(b.city_geog, public.geo_point(p_near_lat, p_near_lng)) / 1000 end,
         (b.r + b.shared * 0.1)::real
  from base b
  order by
    case when p_sort = 'name' then b.name end asc,
    case when p_sort = 'grad_year' then b.grad_year end desc nulls last,
    case when p_sort = 'distance' and p_near_lat is not null
         then st_distance(b.city_geog, public.geo_point(p_near_lat, p_near_lng)) end asc nulls last,
    (b.r + b.shared * 0.1) desc,
    b.name
  limit greatest(least(coalesce(p_lim, 30), 100), 0) offset greatest(coalesce(p_off, 0), 0)
$$;

create or replace function public.directory_facets() returns jsonb
language sql stable set search_path = public as $$
  with p as (select * from public.profiles where discoverable and kind <> 'official')
  select jsonb_build_object(
    'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}') from (select kind, count(*) n from p group by kind) x),
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('code', city, 'n', n) order by n desc), '[]')
               from (select city, count(*) n from p where city is not null group by city) x),
    'colleges', (select coalesce(jsonb_agg(jsonb_build_object('code', college, 'n', n) order by n desc), '[]')
                 from (select college, count(*) n from p where college is not null group by college) x),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('name', company, 'n', n) order by n desc), '[]')
                  from (select company, count(*) n from p where company <> '' group by company order by n desc limit 50) x),
    'majors', (select coalesce(jsonb_agg(jsonb_build_object('name', major, 'n', n) order by n desc), '[]')
               from (select major, count(*) n from p where major <> '' group by major order by n desc limit 50) x),
    'interests', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'n', n) order by n desc), '[]')
                  from (select unnest(interests) slug, count(*) n from p group by 1 order by 2 desc limit 50) x),
    'grad_years', (select jsonb_build_object('min', min(grad_year), 'max', max(grad_year)) from p)
  )
$$;

-- ---------- unified search ("search by words") ----------
create or replace function public.search_all(p_q text, p_types text[] default null, p_lim integer default 20)
returns table (type text, id text, title text, subtitle text, city text, lat double precision, lng double precision,
               starts_at timestamptz, rank real)
language sql stable set search_path = public, extensions as $$
  with q as (select btrim(coalesce(p_q, '')) as text, websearch_to_tsquery('english', coalesce(p_q, '')) as tq),
  hits as (
    (select 'person'::text as type, p.id, p.name as title,
            concat_ws(' · ', nullif(p.job_title, ''), nullif(p.company, ''), case when p.grad_year is not null then '''' || right(p.grad_year::text, 2) end) as subtitle,
            p.city, c.lat, c.lon as lng, null::timestamptz as starts_at,
            (ts_rank(p.search, q.tq) + similarity(p.name, q.text))::real as rank
     from public.profiles p cross join q left join public.cities c on c.code = p.city
     where q.text <> '' and p.discoverable and p.kind <> 'official' and (p.search @@ q.tq or p.name % q.text)
       and (coalesce(cardinality(p_types), 0) = 0 or 'person' = any (p_types))
     order by rank desc limit greatest(coalesce(p_lim, 20), 0))
    union all
    (select 'group', g.id, g.name, g.member_count || ' members', g.city, g.lat, g.lng, null,
            (ts_rank(g.search, q.tq) + similarity(g.name, q.text))::real
     from public.groups g cross join q
     where q.text <> '' and (g.search @@ q.tq or g.name % q.text) and (coalesce(cardinality(p_types), 0) = 0 or 'group' = any (p_types))
     order by 9 desc limit greatest(coalesce(p_lim, 20), 0))
    union all
    (select * from (
       -- one hit per recurring series: its next occurrence
       select distinct on (coalesce(e.series_id, e.id)) 'event', e.id, e.title, e.venue_name, e.city, e.lat, e.lng, e.starts_at,
              (ts_rank(e.search, q.tq) + similarity(e.title, q.text))::real
       from public.events e cross join q
       where q.text <> '' and e.cancelled_at is null and e.starts_at > now() - interval '3 hours'
         and (e.search @@ q.tq or e.title % q.text) and (coalesce(cardinality(p_types), 0) = 0 or 'event' = any (p_types))
       order by coalesce(e.series_id, e.id), e.starts_at
     ) ev order by 9 desc limit greatest(coalesce(p_lim, 20), 0))
    union all
    (select 'post', po.id, po.title, coalesce(po.company, po.kind), po.city, c.lat, c.lon, po.created_at,
            ts_rank(po.search, q.tq)::real
     from public.posts po cross join q left join public.cities c on c.code = po.city
     where q.text <> '' and po.search @@ q.tq and (coalesce(cardinality(p_types), 0) = 0 or 'post' = any (p_types))
       and (po.expires_at is null or po.expires_at > now())
     order by 9 desc limit greatest(coalesce(p_lim, 20), 0))
  )
  select * from hits order by rank desc limit greatest(coalesce(p_lim, 20), 0)
$$;

-- ---------- map ("search by map") ----------
create or replace function public.map_pins(
  p_min_lat double precision,
  p_min_lng double precision,
  p_max_lat double precision,
  p_max_lng double precision,
  p_kinds text[] default array['event', 'group'],
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '30 days',
  p_tags text[] default null,
  p_q text default null,
  p_lim integer default 500
) returns table (kind text, id text, title text, lat double precision, lng double precision, city text, starts_at timestamptz,
                 count integer, tags text[], source text)
language sql stable set search_path = public, extensions as $$
  with q as (select nullif(btrim(coalesce(p_q, '')), '') as text, coalesce(nullif(p_kinds, '{}'), array['event', 'group']) as kinds)
  select * from (
    -- one pin per recurring series: its next occurrence in the window
    (select distinct on (coalesce(e.series_id, e.id)) 'event'::text, e.id, e.title, e.lat, e.lng, e.city, e.starts_at, e.going_count, e.tags, e.source
     from public.events e cross join q
     where 'event' = any (q.kinds) and e.cancelled_at is null and e.starts_at >= p_from and e.starts_at < p_to
       and e.lat between p_min_lat and p_max_lat and e.lng between p_min_lng and p_max_lng
       and (coalesce(cardinality(p_tags), 0) = 0 or e.tags && p_tags) and (q.text is null or e.search @@ websearch_to_tsquery('english', q.text))
     order by coalesce(e.series_id, e.id), e.starts_at)
    union all
    select 'group', g.id, g.name, g.lat, g.lng, g.city, null, g.member_count, array_remove(g.tags || g.topic, null), 'swarm'
    from public.groups g cross join q
    where 'group' = any (q.kinds)
      and g.lat between p_min_lat and p_max_lat and g.lng between p_min_lng and p_max_lng
      and (coalesce(cardinality(p_tags), 0) = 0 or (g.tags || g.topic) && p_tags) and (q.text is null or g.search @@ websearch_to_tsquery('english', q.text))
    union all
    select 'opportunity', po.id, po.title, c.lat, c.lon, po.city, null, po.interested_count, array[po.opp_type], 'swarm'
    from public.posts po join public.cities c on c.code = po.city cross join q
    where 'opportunity' = any (q.kinds) and po.kind = 'opportunity' and (po.expires_at is null or po.expires_at > now())
      and c.lat between p_min_lat and p_max_lat and c.lon between p_min_lng and p_max_lng
      and (coalesce(cardinality(p_tags), 0) = 0 or array[po.opp_type] && p_tags)
      and (q.text is null or po.search @@ websearch_to_tsquery('english', q.text))
  ) pins
  -- busiest pins survive the cap
  order by 8 desc, 2
  limit greatest(least(coalesce(p_lim, 500), 2000), 0)
$$;

-- ---------- social proof ("10 alumni are headed to X at 3:30") ----------
create or replace function public.event_proof(p_event text, p_preview integer default 5) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select public.my_profile_id() as id),
  conn as (select public.connected_ids((select id from me)) as pid),
  mates as (
    select distinct m2.profile_id as pid from public.group_members m1
    join public.group_members m2 on m2.group_id = m1.group_id
    where m1.profile_id = (select id from me) and m2.profile_id <> m1.profile_id
  ),
  att as (
    select a.profile_id, a.status, a.created_at, p.kind, p.name, p.avatar_url,
           a.profile_id in (select pid from conn) as is_conn,
           a.profile_id in (select pid from mates) as is_mate
    from public.event_attendees a join public.profiles p on p.id = a.profile_id
    where a.event_id = p_event
  )
  select case when (select id from me) is not null and public.can_see_event(p_event) then jsonb_build_object(
    'going', (select going_count from public.events where id = p_event),
    'maybe', (select maybe_count from public.events where id = p_event),
    'alumni_going', (select count(*) from att where status = 'going' and kind = 'alumni'),
    'students_going', (select count(*) from att where status = 'going' and kind = 'student'),
    'connections_going', (select count(*) from att where status = 'going' and is_conn),
    'group_mates_going', (select count(*) from att where status = 'going' and is_mate),
    'me', (select status from att where profile_id = (select id from me)),
    'preview', coalesce((
      select jsonb_agg(jsonb_build_object('id', profile_id, 'name', name, 'avatar_url', avatar_url, 'kind', kind, 'connection', is_conn))
      from (select * from att where status = 'going' and profile_id is distinct from (select id from me)
            order by is_conn desc, is_mate desc, created_at limit greatest(coalesce(p_preview, 5), 0)) x
    ), '[]')
  ) end
$$;

-- Upcoming meetups near a point (defaults to your city), with social proof attached.
create or replace function public.upcoming_events(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default 80,
  p_city text default null,
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '14 days',
  p_tags text[] default null,
  p_group text default null,
  p_q text default null,
  p_lim integer default 30,
  p_off integer default 0
) returns table (
  id text, title text, starts_at timestamptz, ends_at timestamptz, venue_name text, address text, city text,
  lat double precision, lng double precision, group_id text, series_id text, source text, external_url text, tags text[],
  cover_url text, going_count integer, distance_km double precision, proof jsonb
)
language sql stable set search_path = public, extensions as $$
  with origin as (
    select coalesce(p_lat, c.lat) as lat, coalesce(p_lng, c.lon) as lng
    from (select 1) x
    left join public.cities c on c.code = coalesce(p_city, (select city from public.profiles where user_id = auth.uid()))
  ),
  q as (select nullif(btrim(coalesce(p_q, '')), '') as text)
  select e.id, e.title, e.starts_at, e.ends_at, e.venue_name, e.address, e.city, e.lat, e.lng, e.group_id, e.series_id,
         e.source, e.external_url, e.tags, e.cover_url, e.going_count,
         case when o.lat is not null then st_distance(e.geog, public.geo_point(o.lat, o.lng)) / 1000 end,
         public.event_proof(e.id)
  from public.events e cross join origin o cross join q
  where e.cancelled_at is null and e.starts_at >= p_from and e.starts_at < p_to
    and (p_group is not null or o.lat is null or p_radius_km is null
         or st_dwithin(e.geog, public.geo_point(o.lat, o.lng), p_radius_km * 1000))
    and (coalesce(cardinality(p_tags), 0) = 0 or e.tags && p_tags)
    and (p_group is null or e.group_id = p_group)
    and (q.text is null or e.search @@ websearch_to_tsquery('english', q.text))
  order by e.starts_at, e.going_count desc
  limit greatest(least(coalesce(p_lim, 30), 100), 0) offset greatest(coalesce(p_off, 0), 0)
$$;

-- ---------- suggestions ----------
-- People like you: shared interests and "down for" activities, shared groups, mutual connections, same city,
-- college, major, nearby class year, overlapping open_to. p_kinds picks students and/or alumni.
create or replace function public.suggest_people(p_kinds text[] default null, p_lim integer default 20, p_off integer default 0)
returns table (
  id text, name text, kind text, headline text, job_title text, company text, city text, college text, major text,
  grad_year integer, avatar_url text, interests text[], score real, shared_interests text[], shared_groups integer,
  mutual_connections integer, reasons text[]
)
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where user_id = auth.uid()),
  my_groups as (select group_id from public.group_members where profile_id = (select id from me)),
  my_conns as (select public.connected_ids((select id from me)) as pid),
  excluded as (
    select addressee as pid from public.connections where requester = (select id from me)
    union select requester from public.connections where addressee = (select id from me)
  ),
  cand as (
    select p.*,
      public.overlap(p.interests, me.interests) as si,
      public.overlap(p.down_for, me.down_for || me.interests) as sd,
      public.overlap(p.open_to, me.open_to) as so,
      (select count(*)::int from public.group_members gm where gm.profile_id = p.id and gm.group_id in (select group_id from my_groups)) as sg,
      (select count(*)::int from public.connected_ids(p.id) x where x in (select pid from my_conns)) as mc,
      coalesce(p.city = me.city, false) as same_city,
      coalesce(p.college = me.college, false) as same_college,
      (p.major <> '' and p.major = me.major) as same_major,
      coalesce(abs(p.grad_year - me.grad_year) <= 2, false) as near_year
    from public.profiles p cross join me
    where p.id <> me.id and p.kind <> 'official' and p.discoverable
      and p.id not in (select pid from excluded)
      and (coalesce(cardinality(p_kinds), 0) = 0 or p.kind = any (p_kinds))
  ),
  scored as (
    select c.*, (3 * cardinality(c.si) + 2 * cardinality(c.sd) + 2 * cardinality(c.so) + 4 * c.sg + 2 * c.mc
                 + 2 * c.same_city::int + c.same_college::int + c.same_major::int + c.near_year::int)::real as score
    from cand c
  )
  select s.id, s.name, s.kind, s.headline, s.job_title, s.company, s.city, s.college, s.major, s.grad_year, s.avatar_url,
         s.interests, s.score, s.si, s.sg, s.mc,
         array_remove(array[
           case when cardinality(s.si) > 0 then
             'Both into ' || (select string_agg(i.label, ', ' order by i.label) from public.interests i where i.slug = any (s.si)) end,
           case when s.sg > 0 then s.sg || case when s.sg = 1 then ' shared group' else ' shared groups' end end,
           case when s.mc > 0 then s.mc || case when s.mc = 1 then ' mutual connection' else ' mutual connections' end end,
           case when s.same_city then 'Also in ' || (select name from public.cities where code = s.city) end,
           case when s.same_major then 'Also studied ' || s.major end,
           case when cardinality(s.so) > 0 then 'Open to ' || array_to_string(s.so, ', ') end
         ], null)
  from scored s
  order by s.score desc, s.name
  limit greatest(least(coalesce(p_lim, 20), 100), 0) offset greatest(coalesce(p_off, 0), 0)
$$;

-- Onboarding "groups you might like" (Substack/GroupMe-style picks). Falls back to popular groups nearby.
create or replace function public.recommend_groups(p_lim integer default 8)
returns table (id text, name text, description text, topic text, tags text[], city text, member_count integer,
               join_policy text, audience text, score real, friends integer, reasons text[])
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where user_id = auth.uid()),
  my_conns as (select public.connected_ids((select id from me)) as pid),
  cand as (
    select g.*,
      public.overlap(array_remove(g.tags || g.topic, null), me.interests || me.down_for) as si,
      (select count(*)::int from public.group_members m where m.group_id = g.id and m.profile_id in (select pid from my_conns)) as fr,
      exists (select 1 from public.invites i where i.group_id = g.id and i.invitee_id = me.id and i.status = 'pending') as invited,
      coalesce(g.city = me.city, false) as same_city
    from public.groups g cross join me
    where public.kind_can_see(me.kind, g.audience)
      and not exists (select 1 from public.group_members m where m.group_id = g.id and m.profile_id = me.id)
  )
  select c.id, c.name, c.description, c.topic, c.tags, c.city, c.member_count, c.join_policy, c.audience,
         (4 * cardinality(c.si) + 3 * c.same_city::int + (c.city is null)::int + 2 * c.fr + 5 * c.invited::int
          + ln(1 + c.member_count))::real as score,
         c.fr,
         array_remove(array[
           case when c.invited then 'You were invited' end,
           case when cardinality(c.si) > 0 then
             'Matches ' || (select string_agg(i.label, ', ' order by i.label) from public.interests i where i.slug = any (c.si)) end,
           case when c.fr > 0 then c.fr || case when c.fr = 1 then ' connection is a member' else ' connections are members' end end,
           case when c.same_city then 'Near you' end
         ], null)
  from cand c
  where c.join_policy = 'open' or c.invited
  order by score desc, c.member_count desc
  limit greatest(least(coalesce(p_lim, 8), 50), 0)
$$;

create or replace function public.recommend_events(p_lim integer default 10, p_days integer default 30)
returns table (id text, title text, starts_at timestamptz, city text, lat double precision, lng double precision, group_id text,
               tags text[], going_count integer, score real, reasons text[], proof jsonb)
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where user_id = auth.uid()),
  my_conns as (select public.connected_ids((select id from me)) as pid),
  cand as (
    -- one recommendation per recurring series: its next occurrence
    select distinct on (coalesce(e.series_id, e.id)) e.*,
      public.overlap(e.tags, me.interests || me.down_for) as si,
      (select count(*)::int from public.event_attendees a where a.event_id = e.id and a.status = 'going'
         and a.profile_id in (select pid from my_conns)) as fr,
      coalesce(e.city = me.city, false) as same_city,
      (e.group_id is not null and public.group_role(e.group_id, me.id) is not null) as in_group
    from public.events e cross join me
    where e.cancelled_at is null and e.starts_at > now() and e.starts_at < now() + make_interval(days => p_days)
      and not exists (select 1 from public.event_attendees a where a.event_id = e.id and a.profile_id = me.id)
      and public.profile_can_see_event(me.id, e.id)
    order by coalesce(e.series_id, e.id), e.starts_at
  )
  select c.id, c.title, c.starts_at, c.city, c.lat, c.lng, c.group_id, c.tags, c.going_count,
         (3 * cardinality(c.si) + 3 * c.same_city::int + 2 * c.fr + 3 * c.in_group::int + ln(1 + c.going_count))::real as score,
         array_remove(array[
           case when c.fr > 0 then c.fr || case when c.fr = 1 then ' connection is going' else ' connections are going' end end,
           case when c.in_group then 'From your group' end,
           case when cardinality(c.si) > 0 then
             'Matches ' || (select string_agg(i.label, ', ' order by i.label) from public.interests i where i.slug = any (c.si)) end,
           case when c.same_city then 'Near you' end
         ], null),
         public.event_proof(c.id)
  from cand c
  order by score desc, c.starts_at
  limit greatest(least(coalesce(p_lim, 10), 50), 0)
$$;

-- ---------- scheduled ----------
-- "12 Yellow Jackets are headed to X at 3:30 PM. Want to join?" for events starting soon, sent once per event
-- to nearby people who match by interest, group, or a connection who is going.
create or replace function public.notify_happening_soon(p_window interval default '6 hours', p_min_going integer default 3)
returns void
language sql security definer set search_path = public as $$
  select public.notify(
    p_profile => p.id, p_type => 'happening_soon',
    p_title => e.going_count || ' Yellow Jackets are headed to ' || e.title || ' at ' || to_char(e.starts_at at time zone c.tz, 'FMHH12:MI AM'),
    p_body => 'Starting soon near you. Want to join?', p_icon => 'users', p_event => e.id, p_dedupe => 'soon:' || e.id)
  from public.events e
  join public.cities c on c.code = e.city
  join public.profiles p on p.city = e.city and p.user_id is not null
  where e.cancelled_at is null and e.starts_at between now() and now() + p_window and e.going_count >= p_min_going
    and not exists (select 1 from public.event_attendees a where a.event_id = e.id and a.profile_id = p.id)
    and public.profile_can_see_event(p.id, e.id)
    and (
      p.interests && e.tags or p.down_for && e.tags
      or (e.group_id is not null and public.group_role(e.group_id, p.id) is not null)
      or exists (select 1 from public.event_attendees a where a.event_id = e.id and a.status = 'going'
                   and a.profile_id in (select public.connected_ids(p.id)))
    )
$$;
revoke execute on function public.notify_happening_soon(interval, integer) from public, anon, authenticated;
