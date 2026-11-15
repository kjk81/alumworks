-- Community: groups, events (one-off, recurring, imported), RSVPs, invites, external calendars.
set search_path = public, extensions;

-- ---------- groups ----------
create table public.groups (
  id text primary key default gen_random_uuid()::text,
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 2000),
  topic text references public.interests (slug) on update cascade on delete set null,
  tags text[] not null default '{}',
  city text references public.cities (code) on update cascade, -- null = virtual / nationwide
  lat double precision,
  lng double precision,
  geog geography(Point, 4326) generated always as (public.geo_point(lat, lng)) stored,
  audience text not null default 'all' check (audience in ('all', 'student', 'alumni')),
  join_policy text not null default 'open' check (join_policy in ('open', 'invite')),
  cover_url text,
  created_by text references public.profiles (id) on delete set null,
  member_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', name), 'A') ||
    setweight(to_tsvector('english', description || ' ' || coalesce(topic, '') || ' ' || public.immutable_array_to_string(tags)), 'B')
  ) stored
);
create index groups_city_idx on public.groups (city);
create index groups_geog_idx on public.groups using gist (geog);
create index groups_tags_idx on public.groups using gin (tags);
create index groups_search_idx on public.groups using gin (search);
create trigger groups_location before insert or update of city, lat, lng on public.groups
  for each row execute function public.fill_location();
create trigger groups_updated_at before update on public.groups for each row execute function public.set_updated_at();

create table public.group_members (
  group_id text not null references public.groups (id) on delete cascade,
  profile_id text not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, profile_id)
);
create index group_members_profile_idx on public.group_members (profile_id);
create trigger group_members_count after insert or update or delete on public.group_members
  for each row execute function public.maintain_count('groups', 'group_id', 'member_count');

-- ---------- external calendars (ICS feeds: Luma, Google, ...) ----------
create table public.external_calendars (
  id text primary key default gen_random_uuid()::text,
  url text not null unique,
  name text not null default '',
  source text not null default 'ics' check (source in ('luma', 'google', 'ics')),
  city text references public.cities (code) on update cascade, -- fallback location for events without coordinates
  group_id text references public.groups (id) on delete set null,
  added_by text references public.profiles (id) on delete set null,
  active boolean not null default true,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

-- Server-side geocoder cache (service role only).
create table public.geocode_cache (
  query text primary key,
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now()
);

-- ---------- events ----------
-- Recurring meetups: a series template that materializes concrete events a few weeks ahead,
-- so RSVPs, "who's going" and reminders all work per occurrence.
create table public.event_series (
  id text primary key default gen_random_uuid()::text,
  title text not null check (length(btrim(title)) between 1 and 140),
  description text not null default '',
  group_id text references public.groups (id) on delete cascade,
  host_id text references public.profiles (id) on delete set null,
  venue_name text not null default '',
  address text not null default '',
  city text references public.cities (code) on update cascade,
  lat double precision,
  lng double precision,
  tags text[] not null default '{}',
  audience text not null default 'all' check (audience in ('all', 'student', 'alumni')),
  visibility text not null default 'public' check (visibility in ('public', 'group')),
  weekday smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  duration interval not null default '2 hours',
  interval_weeks smallint not null default 1 check (interval_weeks between 1 and 4),
  tz text not null default 'America/New_York',
  starts_on date not null default current_date,
  until date,
  created_at timestamptz not null default now(),
  check (visibility <> 'group' or group_id is not null)
);
create trigger event_series_location before insert or update of city, lat, lng on public.event_series
  for each row execute function public.fill_location();

create table public.events (
  id text primary key default gen_random_uuid()::text,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz check (ends_at is null or ends_at >= starts_at),
  venue_name text not null default '',
  address text not null default '',
  city text references public.cities (code) on update cascade,
  lat double precision,
  lng double precision,
  geog geography(Point, 4326) generated always as (public.geo_point(lat, lng)) stored,
  group_id text references public.groups (id) on delete cascade,
  host_id text references public.profiles (id) on delete set null,
  series_id text references public.event_series (id) on delete cascade,
  audience text not null default 'all' check (audience in ('all', 'student', 'alumni')),
  visibility text not null default 'public' check (visibility in ('public', 'group', 'private')),
  capacity integer check (capacity > 0),
  tags text[] not null default '{}',
  cover_url text,
  source text not null default 'swarm' check (source in ('swarm', 'ics', 'link')),
  external_url text,
  external_uid text,
  calendar_id text references public.external_calendars (id) on delete cascade,
  going_count integer not null default 0,
  maybe_count integer not null default 0,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', description || ' ' || venue_name || ' ' || public.immutable_array_to_string(tags)), 'B')
  ) stored,
  check (visibility <> 'group' or group_id is not null),
  unique (calendar_id, external_uid),
  unique (series_id, starts_at)
);
create unique index events_link_url_idx on public.events (external_url) where calendar_id is null and external_url is not null;
create index events_starts_idx on public.events (starts_at) where cancelled_at is null;
create index events_city_starts_idx on public.events (city, starts_at);
create index events_geog_idx on public.events using gist (geog);
create index events_group_idx on public.events (group_id, starts_at);
create index events_tags_idx on public.events using gin (tags);
create index events_search_idx on public.events using gin (search);
create trigger events_location before insert or update of city, lat, lng on public.events
  for each row execute function public.fill_location();
create trigger events_updated_at before update on public.events for each row execute function public.set_updated_at();

create table public.event_attendees (
  event_id text not null references public.events (id) on delete cascade,
  profile_id text not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('going', 'maybe')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, profile_id)
);
create index event_attendees_profile_idx on public.event_attendees (profile_id, status);
create trigger attendees_going_count after insert or update or delete on public.event_attendees
  for each row execute function public.maintain_count('events', 'event_id', 'going_count', 'status', 'going');
create trigger attendees_maybe_count after insert or update or delete on public.event_attendees
  for each row execute function public.maintain_count('events', 'event_id', 'maybe_count', 'status', 'maybe');

-- ---------- invites ----------
-- Direct invites (invitee_id) or share links (token), to exactly one event or group.
create table public.invites (
  id text primary key default gen_random_uuid()::text,
  inviter_id text not null references public.profiles (id) on delete cascade,
  invitee_id text references public.profiles (id) on delete cascade,
  token text unique,
  event_id text references public.events (id) on delete cascade,
  group_id text references public.groups (id) on delete cascade,
  message text not null default '' check (length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  uses integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (num_nonnulls(event_id, group_id) = 1),
  check (num_nonnulls(invitee_id, token) = 1)
);
create unique index invites_pending_idx on public.invites (invitee_id, event_id, group_id) nulls not distinct
  where status = 'pending' and invitee_id is not null;
create index invites_invitee_idx on public.invites (invitee_id, status);

-- ---------- access helpers ----------
create or replace function public.group_role(p_group text, p_profile text) returns text
language sql stable security definer set search_path = public as $$
  select role from public.group_members where group_id = p_group and profile_id = p_profile
$$;

create or replace function public.my_group_role(p_group text) returns text
language sql stable set search_path = public as $$
  select public.group_role(p_group, public.my_profile_id())
$$;

create or replace function public.profile_can_see_event(p_profile text, p_event text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.events e
    left join public.profiles v on v.id = p_profile
    where e.id = p_event and (
      e.host_id = p_profile
      or (public.kind_can_see(v.kind, e.audience) and (
        e.visibility = 'public'
        or (e.visibility = 'group' and public.group_role(e.group_id, p_profile) is not null)
        or exists (select 1 from public.event_attendees a where a.event_id = e.id and a.profile_id = p_profile)
        or exists (select 1 from public.invites i where i.event_id = e.id and i.invitee_id = p_profile and i.status <> 'declined')
      ))
    )
  )
$$;

create or replace function public.can_see_event(p_event text) returns boolean
language sql stable set search_path = public as $$
  select public.profile_can_see_event(public.my_profile_id(), p_event)
$$;

-- 'student' -> 'students', for "This group is for students only".
create or replace function public.audience_noun(aud text) returns text
language sql immutable set search_path = public as $$
  select case aud when 'student' then 'students' else aud end
$$;

-- RSVP-going guards shared by rsvp() and invite acceptance.
create or replace function public._check_can_go(e public.events, p_profile text) returns void
language plpgsql stable set search_path = public as $$
begin
  if e.cancelled_at is not null then raise exception 'This event was cancelled'; end if;
  if e.capacity is not null and e.going_count >= e.capacity
     and not exists (select 1 from public.event_attendees where event_id = e.id and profile_id = p_profile and status = 'going') then
    raise exception 'This event is full';
  end if;
end $$;

-- ---------- internal writers (not callable by clients) ----------
create or replace function public._add_group_member(p_group text, p_profile text, p_role text default 'member') returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into public.group_members (group_id, profile_id, role) values (p_group, p_profile, p_role) on conflict do nothing;
  return found;
end $$;

create or replace function public._set_rsvp(p_event text, p_profile text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status = 'none' then
    delete from public.event_attendees where event_id = p_event and profile_id = p_profile;
  else
    insert into public.event_attendees (event_id, profile_id, status) values (p_event, p_profile, p_status)
    on conflict (event_id, profile_id) do update set status = excluded.status, updated_at = now()
    where public.event_attendees.status is distinct from excluded.status;
  end if;
end $$;

revoke execute on function public._add_group_member(text, text, text) from public, anon, authenticated;
revoke execute on function public._set_rsvp(text, text, text) from public, anon, authenticated;
revoke execute on function public._check_can_go(public.events, text) from public, anon, authenticated;

-- ---------- groups rpc ----------
create or replace function public.create_group(
  p_name text,
  p_description text default '',
  p_topic text default null,
  p_tags text[] default '{}',
  p_city text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_audience text default 'all',
  p_join_policy text default 'open',
  p_cover_url text default null,
  p_id text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); gid text;
begin
  if me is null then raise exception 'No profile'; end if;
  if not public.can_see_audience(p_audience) then raise exception 'You cannot create a group for that audience'; end if;
  insert into public.groups (id, name, description, topic, tags, city, lat, lng, audience, join_policy, cover_url, created_by)
  values (coalesce(nullif(p_id, ''), gen_random_uuid()::text), btrim(p_name), coalesce(p_description, ''),
          (select slug from public.interests where slug = p_topic), coalesce(p_tags, '{}'), nullif(p_city, ''),
          p_lat, p_lng, p_audience, p_join_policy, p_cover_url, me)
  returning id into gid;
  perform public._add_group_member(gid, me, 'owner');
  return gid;
end $$;

-- Returns true if newly joined. Invite-only groups need a pending invite.
create or replace function public.join_group(p_group text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); g public.groups;
begin
  if me is null then raise exception 'No profile'; end if;
  select * into g from public.groups where id = p_group;
  if not found then raise exception 'Unknown group'; end if;
  if public.group_role(p_group, me) is not null then return false; end if;
  if not public.can_see_audience(g.audience) then raise exception 'This group is for % only', public.audience_noun(g.audience); end if;
  update public.invites set status = 'accepted', responded_at = now()
    where group_id = p_group and invitee_id = me and status = 'pending';
  if g.join_policy = 'invite' and not found then raise exception 'This group is invite-only'; end if;
  return public._add_group_member(p_group, me);
end $$;

-- Bulk join for onboarding ("pick a few groups"). Skips groups you cannot join. Returns how many were joined.
create or replace function public.join_groups(p_groups text[]) returns integer
language plpgsql security definer set search_path = public as $$
declare g text; n integer := 0;
begin
  foreach g in array coalesce(p_groups, '{}') loop
    begin
      if public.join_group(g) then n := n + 1; end if;
    exception when others then
      null;
    end;
  end loop;
  return n;
end $$;

-- Leaving as owner hands ownership to the longest-standing admin (or member).
create or replace function public.leave_group(p_group text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); r text;
begin
  if me is null then raise exception 'No profile'; end if;
  delete from public.group_members where group_id = p_group and profile_id = me returning role into r;
  if r = 'owner' then
    update public.group_members set role = 'owner'
    where (group_id, profile_id) = (
      select group_id, profile_id from public.group_members where group_id = p_group
      order by (role = 'admin') desc, joined_at limit 1
    );
  end if;
end $$;

create or replace function public.set_member_role(p_group text, p_profile text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_group_role(p_group) is distinct from 'owner' then raise exception 'Only the owner can change roles'; end if;
  if p_role is null or p_role not in ('admin', 'member') then raise exception 'Role must be admin or member'; end if;
  update public.group_members set role = p_role where group_id = p_group and profile_id = p_profile and role <> 'owner';
end $$;

create or replace function public.remove_group_member(p_group text, p_profile text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_group_role(p_group), '') not in ('owner', 'admin') then raise exception 'Only owners and admins can remove members'; end if;
  delete from public.group_members where group_id = p_group and profile_id = p_profile and role <> 'owner';
end $$;

-- ---------- events rpc ----------
create or replace function public.create_event(
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_description text default '',
  p_venue_name text default '',
  p_address text default '',
  p_city text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_group_id text default null,
  p_audience text default 'all',
  p_visibility text default 'public',
  p_capacity integer default null,
  p_tags text[] default '{}',
  p_cover_url text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); eid text;
begin
  if me is null then raise exception 'No profile'; end if;
  if not public.can_see_audience(p_audience) then raise exception 'You cannot host an event for that audience'; end if;
  if p_group_id is not null and public.group_role(p_group_id, me) is null then raise exception 'Join the group to host its events'; end if;
  insert into public.events (title, description, starts_at, ends_at, venue_name, address, city, lat, lng, group_id, host_id,
                             audience, visibility, capacity, tags, cover_url)
  values (btrim(p_title), coalesce(p_description, ''), p_starts_at, p_ends_at, coalesce(p_venue_name, ''), coalesce(p_address, ''),
          nullif(p_city, ''), p_lat, p_lng, p_group_id, me, p_audience, p_visibility, p_capacity, coalesce(p_tags, '{}'), p_cover_url)
  returning id into eid;
  perform public._set_rsvp(eid, me, 'going');
  return eid;
end $$;

create or replace function public.rsvp(p_event text, p_status text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); e public.events;
begin
  if me is null then raise exception 'No profile'; end if;
  if p_status is null or p_status not in ('going', 'maybe', 'none') then raise exception 'Status must be going, maybe or none'; end if;
  if not public.profile_can_see_event(me, p_event) then raise exception 'Event not found'; end if;
  select * into e from public.events where id = p_event;
  if e.cancelled_at is not null and p_status <> 'none' then raise exception 'This event was cancelled'; end if;
  if p_status = 'going' then perform public._check_can_go(e, me); end if;
  perform public._set_rsvp(p_event, me, p_status);
  if p_status <> 'none' then
    update public.invites set status = 'accepted', responded_at = now()
      where event_id = p_event and invitee_id = me and status = 'pending';
  end if;
  return p_status;
end $$;

-- Creates concrete occurrences from now until now + horizon. Idempotent.
create or replace function public.materialize_series(p_series text, p_horizon interval default '8 weeks') returns integer
language plpgsql security definer set search_path = public as $$
declare s public.event_series; d date; step integer; today date; n integer := 0; at_ts timestamptz;
begin
  select * into s from public.event_series where id = p_series;
  if not found then return 0; end if;
  step := 7 * s.interval_weeks;
  today := (now() at time zone s.tz)::date;
  d := s.starts_on + ((s.weekday - extract(dow from s.starts_on)::int + 7) % 7);
  if d < today then d := d + ((today - d) / step) * step; end if;
  while d <= ((now() + p_horizon) at time zone s.tz)::date and (s.until is null or d <= s.until) loop
    at_ts := (d + s.start_time) at time zone s.tz;
    if at_ts >= now() then
      insert into public.events (title, description, starts_at, ends_at, venue_name, address, city, lat, lng, group_id, host_id,
                                 series_id, audience, visibility, tags)
      values (s.title, s.description, at_ts, at_ts + s.duration, s.venue_name, s.address, s.city, s.lat, s.lng, s.group_id,
              s.host_id, s.id, s.audience, s.visibility, s.tags)
      on conflict (series_id, starts_at) do nothing;
      if found then n := n + 1; end if;
    end if;
    d := d + step;
  end loop;
  return n;
end $$;
-- Internal: a client-chosen p_horizon could create unbounded occurrences.
revoke execute on function public.materialize_series(text, interval) from public, anon, authenticated;

create or replace function public.materialize_all_series(p_horizon interval default '8 weeks') returns integer
language plpgsql security definer set search_path = public as $$
declare sid text; n integer := 0;
begin
  for sid in select id from public.event_series where until is null or until >= current_date loop
    n := n + public.materialize_series(sid, p_horizon);
  end loop;
  return n;
end $$;
revoke execute on function public.materialize_all_series(interval) from public, anon, authenticated;

create or replace function public.create_event_series(
  p_title text,
  p_weekday smallint,
  p_start_time time,
  p_duration interval default '2 hours',
  p_interval_weeks smallint default 1,
  p_starts_on date default null, -- null = today in the series' time zone
  p_until date default null,
  p_tz text default null,
  p_description text default '',
  p_venue_name text default '',
  p_address text default '',
  p_city text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_group_id text default null,
  p_audience text default 'all',
  p_visibility text default 'public',
  p_tags text[] default '{}'
) returns text
language plpgsql security definer set search_path = public as $$
declare
  me text := public.my_profile_id(); sid text;
  zone text := coalesce(p_tz, (select tz from public.cities where code = p_city), 'America/New_York');
begin
  if me is null then raise exception 'No profile'; end if;
  if not public.can_see_audience(p_audience) then raise exception 'You cannot host an event for that audience'; end if;
  if p_group_id is not null and public.group_role(p_group_id, me) is null then raise exception 'Join the group to host its events'; end if;
  insert into public.event_series (title, description, group_id, host_id, venue_name, address, city, lat, lng, tags, audience,
                                   visibility, weekday, start_time, duration, interval_weeks, tz, starts_on, until)
  values (btrim(p_title), coalesce(p_description, ''), p_group_id, me, coalesce(p_venue_name, ''), coalesce(p_address, ''),
          nullif(p_city, ''), p_lat, p_lng, coalesce(p_tags, '{}'), p_audience, p_visibility, p_weekday, p_start_time,
          p_duration, p_interval_weeks, zone, coalesce(p_starts_on, (now() at time zone zone)::date), p_until)
  returning id into sid;
  perform public.materialize_series(sid);
  return sid;
end $$;

-- Template edits flow into future occurrences; schedule changes drop empty future occurrences and regenerate.
create or replace function public.series_propagate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.weekday, new.start_time, new.duration, new.interval_weeks, new.starts_on, new.until, new.tz)
     is distinct from (old.weekday, old.start_time, old.duration, old.interval_weeks, old.starts_on, old.until, old.tz) then
    delete from public.events where series_id = new.id and starts_at > now() and going_count = 0 and maybe_count = 0;
  end if;
  update public.events set title = new.title, description = new.description, venue_name = new.venue_name, address = new.address,
    city = new.city, lat = new.lat, lng = new.lng, tags = new.tags, audience = new.audience, visibility = new.visibility,
    group_id = new.group_id
  where series_id = new.id and starts_at > now();
  perform public.materialize_series(new.id);
  return null;
end $$;
create trigger event_series_propagate after update on public.event_series for each row execute function public.series_propagate();

-- ---------- invites rpc ----------
create or replace function public.send_invites(p_invitees text[], p_event text default null, p_group text default null, p_message text default '')
returns integer
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); aud text; n integer;
begin
  if me is null then raise exception 'No profile'; end if;
  if num_nonnulls(p_event, p_group) <> 1 then raise exception 'Invite to exactly one event or group'; end if;
  if p_event is not null then
    if not public.profile_can_see_event(me, p_event) then raise exception 'Event not found'; end if;
    if (select cancelled_at from public.events where id = p_event) is not null then raise exception 'This event was cancelled'; end if;
    select audience into aud from public.events where id = p_event;
  else
    if public.group_role(p_group, me) is null then raise exception 'Join the group before inviting people'; end if;
    select audience into aud from public.groups where id = p_group;
  end if;
  insert into public.invites (inviter_id, invitee_id, event_id, group_id, message)
  select me, p.id, p_event, p_group, coalesce(p_message, '')
  from public.profiles p
  where p.id = any (p_invitees) and p.id <> me and public.kind_can_see(p.kind, aud)
    and (p_group is null or not exists (select 1 from public.group_members m where m.group_id = p_group and m.profile_id = p.id))
    and (p_event is null or not exists (select 1 from public.event_attendees a where a.event_id = p_event and a.profile_id = p.id))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.create_invite_link(p_event text default null, p_group text default null, p_expires_in interval default '14 days')
returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); tok text := replace(gen_random_uuid()::text, '-', '');
begin
  if me is null then raise exception 'No profile'; end if;
  if num_nonnulls(p_event, p_group) <> 1 then raise exception 'Invite to exactly one event or group'; end if;
  if p_event is not null and not public.profile_can_see_event(me, p_event) then raise exception 'Event not found'; end if;
  if p_event is not null and (select cancelled_at from public.events where id = p_event) is not null then
    raise exception 'This event was cancelled';
  end if;
  if p_group is not null and public.group_role(p_group, me) is null then raise exception 'Join the group before inviting people'; end if;
  insert into public.invites (inviter_id, token, event_id, group_id, expires_at)
  values (me, tok, p_event, p_group, now() + p_expires_in);
  return tok;
end $$;

-- What a share link points at, so the UI can preview it before accepting.
create or replace function public.invite_preview(p_token text)
returns table (event_id text, group_id text, title text, starts_at timestamptz, inviter_name text, expired boolean)
language sql stable security definer set search_path = public as $$
  select i.event_id, i.group_id, coalesce(e.title, g.name), e.starts_at, p.name,
         i.expires_at is not null and i.expires_at < now()
  from public.invites i
  join public.profiles p on p.id = i.inviter_id
  left join public.events e on e.id = i.event_id
  left join public.groups g on g.id = i.group_id
  where i.token = p_token
$$;

-- Shared accept path for direct invites and links: RSVP going / join the group.
create or replace function public._accept_invite(i public.invites, p_profile text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare aud text; e public.events;
begin
  select coalesce((select audience from public.events where id = i.event_id), (select audience from public.groups where id = i.group_id))
    into aud;
  if not public.kind_can_see((select kind from public.profiles where id = p_profile), aud) then
    raise exception 'This invite is for % only', public.audience_noun(aud);
  end if;
  if i.event_id is not null then
    select * into e from public.events where id = i.event_id;
    perform public._check_can_go(e, p_profile);
    perform public._set_rsvp(i.event_id, p_profile, 'going');
  else
    perform public._add_group_member(i.group_id, p_profile);
  end if;
  return jsonb_build_object('event_id', i.event_id, 'group_id', i.group_id);
end $$;
revoke execute on function public._accept_invite(public.invites, text) from public, anon, authenticated;

create or replace function public.respond_invite(p_invite text, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); i public.invites;
begin
  select * into i from public.invites where id = p_invite and invitee_id = me and status = 'pending';
  if not found then raise exception 'Invite not found'; end if;
  update public.invites set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now() where id = p_invite;
  if not p_accept then return jsonb_build_object('event_id', i.event_id, 'group_id', i.group_id); end if;
  return public._accept_invite(i, me);
end $$;

create or replace function public.accept_invite_link(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); i public.invites;
begin
  if me is null then raise exception 'No profile'; end if;
  select * into i from public.invites where token = p_token;
  if not found or (i.expires_at is not null and i.expires_at < now()) then raise exception 'This invite link expired'; end if;
  update public.invites set uses = uses + 1 where id = i.id;
  return public._accept_invite(i, me);
end $$;

-- ---------- badges ----------
create or replace function public.community_badges() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Branch on the table before touching its columns: PL/pgSQL resolves every field in a condition it evaluates.
  if tg_table_name = 'groups' then
    if new.created_by is not null then perform public.award_badge(new.created_by, 'founder'); end if;
  elsif tg_table_name = 'events' then
    if new.host_id is not null and new.source = 'swarm' then perform public.award_badge(new.host_id, 'host'); end if;
  elsif new.status = 'going'
        and (select count(*) from public.event_attendees where profile_id = new.profile_id and status = 'going') >= 5 then
    perform public.award_badge(new.profile_id, 'regular');
  end if;
  return null;
end $$;
create trigger groups_badges after insert on public.groups for each row execute function public.community_badges();
create trigger events_badges after insert on public.events for each row execute function public.community_badges();
create trigger attendees_badges after insert or update of status on public.event_attendees
  for each row execute function public.community_badges();

-- ---------- row level security ----------
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.external_calendars enable row level security;
alter table public.geocode_cache enable row level security;
alter table public.event_series enable row level security;
alter table public.events enable row level security;
alter table public.event_attendees enable row level security;
alter table public.invites enable row level security;

-- Writes to groups/events/members/attendees/invites go through the RPCs above.
revoke insert, update, delete on public.groups, public.group_members, public.event_series, public.events,
  public.event_attendees, public.invites from anon, authenticated;
grant update (name, description, topic, tags, city, lat, lng, audience, join_policy, cover_url) on public.groups to authenticated;
grant delete on public.groups, public.events, public.event_series, public.invites to authenticated;
revoke insert, update on public.external_calendars from anon, authenticated;
grant insert (url, name, source, city, group_id, added_by) on public.external_calendars to authenticated;
grant update (name, city, group_id, active) on public.external_calendars to authenticated;
grant update (title, description, starts_at, ends_at, venue_name, address, city, lat, lng, audience, visibility, capacity, tags,
  cover_url, cancelled_at) on public.events to authenticated;
grant update (title, description, venue_name, address, city, lat, lng, tags, audience, visibility, weekday, start_time, duration,
  interval_weeks, tz, starts_on, until) on public.event_series to authenticated;

create policy groups_read on public.groups for select to authenticated
  using (public.can_see_audience(audience) or public.my_group_role(id) is not null);
create policy groups_update on public.groups for update to authenticated
  using (public.my_group_role(id) in ('owner', 'admin'))
  with check (public.my_group_role(id) in ('owner', 'admin') and public.can_see_audience(audience));
create policy groups_delete on public.groups for delete to authenticated using (public.my_group_role(id) = 'owner');

create policy members_read on public.group_members for select to authenticated using (true);

-- Feed URLs can embed secrets (Google's private iCal links), so only the person who added one and the group's admins see it.
create policy calendars_read on public.external_calendars for select to authenticated
  using (added_by = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin'));
create policy calendars_insert on public.external_calendars for insert to authenticated
  with check (added_by = public.my_profile_id() and (group_id is null or public.my_group_role(group_id) in ('owner', 'admin')));
create policy calendars_update on public.external_calendars for update to authenticated
  using (added_by = public.my_profile_id()) with check (added_by = public.my_profile_id());
create policy calendars_delete on public.external_calendars for delete to authenticated using (added_by = public.my_profile_id());

create policy series_read on public.event_series for select to authenticated
  using (host_id = public.my_profile_id()
         or (public.can_see_audience(audience) and (visibility = 'public' or public.my_group_role(group_id) is not null)));
create policy series_write on public.event_series for update to authenticated
  using (host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin'))
  with check ((host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin')) and public.can_see_audience(audience));
create policy series_delete on public.event_series for delete to authenticated
  using (host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin'));

create policy events_read on public.events for select to authenticated using (public.can_see_event(id));
create policy events_update on public.events for update to authenticated
  using (host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin'))
  with check ((host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin')) and public.can_see_audience(audience));
create policy events_delete on public.events for delete to authenticated
  using (host_id = public.my_profile_id() or public.my_group_role(group_id) in ('owner', 'admin'));

create policy attendees_read on public.event_attendees for select to authenticated using (public.can_see_event(event_id));

create policy invites_read on public.invites for select to authenticated
  using (inviter_id = public.my_profile_id() or invitee_id = public.my_profile_id());
create policy invites_delete on public.invites for delete to authenticated using (inviter_id = public.my_profile_id());
