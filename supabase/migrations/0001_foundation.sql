-- Swarm: Georgia Tech alumni + student network.
-- Foundation: extensions, shared helpers, lookup tables. Text ids keep seed data readable (priya, i0).
set search_path = public, extensions;

create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- ---------- shared helpers ----------
-- array_to_string is only STABLE; text[] -> text is safe to treat as immutable so it can feed generated tsvectors.
create or replace function public.immutable_array_to_string(a text[]) returns text
language sql immutable parallel safe set search_path = public as $$
  select coalesce(array_to_string(a, ' '), '')
$$;

create or replace function public.geo_point(p_lat double precision, p_lng double precision) returns geography
language sql immutable parallel safe set search_path = public, extensions as $$
  select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
$$;

create or replace function public.overlap_count(a text[], b text[]) returns integer
language sql immutable parallel safe set search_path = public as $$
  select count(*)::int from (select unnest(a) intersect select unnest(b)) x
$$;

create or replace function public.overlap(a text[], b text[]) returns text[]
language sql immutable parallel safe set search_path = public as $$
  select coalesce(array(select unnest(a) intersect select unnest(b) order by 1), '{}')
$$;

-- "Sat 3:30 PM" in the event's local time zone, for notification copy.
create or replace function public.fmt_local(ts timestamptz, tz text) returns text
language sql stable set search_path = public as $$
  select to_char(ts at time zone coalesce(tz, 'America/New_York'), 'Dy FMHH12:MI AM')
$$;

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- lookup tables ----------
create table public.cities (
  code text primary key,
  name text not null,
  lon double precision not null,
  lat double precision not null,
  tz text not null default 'America/New_York',
  geog geography(Point, 4326) generated always as (public.geo_point(lat, lon)) stored
);
create index cities_geog_idx on public.cities using gist (geog);

-- GT colleges ("school" in directory filters).
create table public.colleges (
  code text primary key,
  name text not null
);

-- Canonical interest vocabulary. Profiles, groups, events and posts store slugs in text[] columns.
create table public.interests (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null,
  category text not null default 'hobby' check (category in ('hobby', 'sport', 'career', 'passion', 'identity', 'social')),
  icon text not null default ''
);

create table public.badges (
  code text primary key,
  name text not null,
  icon text not null,
  description text not null
);
insert into public.badges (code, name, icon, description) values
  ('buzz', 'Current Yellow Jacket', 'bee', 'A current Georgia Tech student'),
  ('alum', 'GT Alum', 'cap', 'A Georgia Tech graduate'),
  ('verified', 'Verified Alum', 'check', 'Alumni status confirmed'),
  ('og', 'Early Swarm', 'star', 'One of the first 100 members'),
  ('founder', 'Group Founder', 'flag', 'Started a group'),
  ('host', 'Host', 'calendar', 'Hosted an event'),
  ('connector', 'Connector', 'users', 'Made 10 connections'),
  ('regular', 'Regular', 'repeat', 'Going to 5 or more events');

-- Nearest hub city to a point (optionally within p_max_km); used to place imported events and pins.
create or replace function public.nearest_city(p_lat double precision, p_lng double precision, p_max_km double precision default null)
returns text
language sql stable set search_path = public, extensions as $$
  select code from public.cities
  where p_max_km is null or st_dwithin(geog, public.geo_point(p_lat, p_lng), p_max_km * 1000)
  order by geog <-> public.geo_point(p_lat, p_lng) limit 1
$$;

-- BEFORE trigger for any table with (city, lat, lng): fill coordinates from the city, or the city from coordinates.
create or replace function public.fill_location() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if tg_op = 'UPDATE' and new.city is not null and new.city is distinct from old.city
     and new.lat is not distinct from old.lat and new.lng is not distinct from old.lng then
    new.lat := null;
    new.lng := null;
  end if;
  if new.lat is null and new.city is not null then
    select c.lat, c.lon into new.lat, new.lng from public.cities c where c.code = new.city;
  elsif new.city is null and new.lat is not null and new.lng is not null then
    new.city := public.nearest_city(new.lat, new.lng, 150);
  end if;
  return new;
end $$;

-- AFTER trigger keeping a denormalized counter on a parent row in sync.
-- Args: parent table, child FK column, counter column [, child filter column, filter value].
-- e.g. maintain_count('events', 'event_id', 'going_count', 'status', 'going')
create or replace function public.maintain_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tbl text := tg_argv[0]; fk text := tg_argv[1]; col text := tg_argv[2]; fcol text := tg_argv[3]; fval text := tg_argv[4];
  old_key text; new_key text; old_hit boolean := false; new_hit boolean := false;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    old_key := to_jsonb(old) ->> fk;
    old_hit := old_key is not null and (fcol is null or to_jsonb(old) ->> fcol = fval);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new_key := to_jsonb(new) ->> fk;
    new_hit := new_key is not null and (fcol is null or to_jsonb(new) ->> fcol = fval);
  end if;
  if old_hit and (not new_hit or old_key is distinct from new_key) then
    execute format('update public.%I set %I = greatest(%I - 1, 0) where id = $1', tbl, col, col) using old_key;
  end if;
  if new_hit and (not old_hit or old_key is distinct from new_key) then
    execute format('update public.%I set %I = %I + 1 where id = $1', tbl, col, col) using new_key;
  end if;
  return null;
end $$;

alter table public.cities enable row level security;
alter table public.colleges enable row level security;
alter table public.interests enable row level security;
alter table public.badges enable row level security;
create policy cities_read on public.cities for select to authenticated using (true);
create policy colleges_read on public.colleges for select to authenticated using (true);
create policy interests_read on public.interests for select to authenticated using (true);
create policy badges_read on public.badges for select to authenticated using (true);
