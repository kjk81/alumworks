-- People: profiles, private signup fields, badges, mutual connections.
-- Seed profiles are "unclaimed" (user_id is null); real sign-ups create their own row via create_my_profile().
set search_path = public, extensions;

create table public.profiles (
  id text primary key default gen_random_uuid()::text,
  user_id uuid unique references auth.users (id) on delete cascade,
  kind text not null check (kind in ('student', 'alumni', 'official')),
  first_name text not null check (length(btrim(first_name)) between 1 and 60),
  last_name text not null default '' check (length(last_name) <= 60),
  name text generated always as (btrim(first_name || ' ' || last_name)) stored,
  pronouns text not null default '',
  avatar_url text,
  headline text not null default '' check (length(headline) <= 140),
  bio text not null default '' check (length(bio) <= 1000),
  job_title text not null default '',
  company text not null default '',
  industry text not null default '',
  city text references public.cities (code) on update cascade,
  college text references public.colleges (code),
  major text not null default '',
  degree text not null default '',
  grad_year integer check (grad_year between 1900 and 2100),
  interests text[] not null default '{}',
  open_to text[] not null default '{}',
  down_for text[] not null default '{}', -- "looking for people to ___ with"
  availability text[] not null default '{}', -- "Tue-eve", "Sat-am", ...
  prompts jsonb not null default '[]' check (jsonb_typeof(prompts) = 'array' and jsonb_array_length(prompts) <= 3),
  hometown text not null default '',
  socials jsonb not null default '{}' check (jsonb_typeof(socials) = 'object'),
  discoverable boolean not null default true,
  verified_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', first_name || ' ' || last_name), 'A') ||
    setweight(to_tsvector('english', job_title || ' ' || company || ' ' || headline), 'B') ||
    setweight(to_tsvector('english', major || ' ' || industry || ' ' || public.immutable_array_to_string(interests) || ' ' || public.immutable_array_to_string(down_for)), 'C') ||
    setweight(to_tsvector('english', bio || ' ' || hometown), 'D')
  ) stored
);
create index profiles_city_idx on public.profiles (city);
create index profiles_kind_idx on public.profiles (kind, grad_year);
create index profiles_college_idx on public.profiles (college);
create index profiles_interests_idx on public.profiles using gin (interests);
create index profiles_open_to_idx on public.profiles using gin (open_to);
create index profiles_search_idx on public.profiles using gin (search);
create index profiles_name_trgm_idx on public.profiles using gin (name gin_trgm_ops);
create index profiles_company_trgm_idx on public.profiles using gin (company gin_trgm_ops);
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

-- Only the owner can read these. Alumni self-report their GT student ID at signup; verification comes later
-- (set verified_at here and on profiles). Uniqueness is only enforced once an ID is verified, so nobody can
-- squat on someone else's ID before then.
create table public.profile_private (
  profile_id text primary key references public.profiles (id) on delete cascade,
  student_id text check (student_id ~ '^[0-9]{5,12}$'),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index profile_private_verified_student_id on public.profile_private (student_id) where verified_at is not null;

create table public.profile_badges (
  profile_id text not null references public.profiles (id) on delete cascade,
  badge text not null references public.badges (code),
  awarded_at timestamptz not null default now(),
  primary key (profile_id, badge)
);

-- Mutual connections: a pending request becomes accepted; declining deletes the row.
create table public.connections (
  requester text not null references public.profiles (id) on delete cascade,
  addressee text not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index connections_pair_idx on public.connections (least(requester, addressee), greatest(requester, addressee));
create index connections_addressee_idx on public.connections (addressee);

-- ---------- identity helpers ----------
create or replace function public.my_profile_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid()
$$;

create or replace function public.my_kind() returns text
language sql stable security definer set search_path = public as $$
  select kind from public.profiles where user_id = auth.uid()
$$;

-- Audience rule shared by groups, events and posts: 'all', or your own kind. Official sees and targets everything.
create or replace function public.kind_can_see(viewer_kind text, aud text) returns boolean
language sql immutable set search_path = public as $$
  select aud = 'all' or aud = viewer_kind or viewer_kind = 'official'
$$;

create or replace function public.can_see_audience(aud text) returns boolean
language sql stable set search_path = public as $$
  select public.kind_can_see(public.my_kind(), aud)
$$;

create or replace function public.connected_ids(p_profile text) returns setof text
language sql stable security definer set search_path = public as $$
  select case when requester = p_profile then addressee else requester end
  from public.connections
  where status = 'accepted' and (requester = p_profile or addressee = p_profile)
$$;
-- Anyone's connection list: only for definer functions, which scope it to the caller.
revoke execute on function public.connected_ids(text) from public, anon, authenticated;

create or replace function public.award_badge(p_profile text, p_badge text) returns void
language sql security definer set search_path = public as $$
  insert into public.profile_badges (profile_id, badge) values (p_profile, p_badge) on conflict do nothing
$$;
revoke execute on function public.award_badge(text, text) from public, anon, authenticated;

-- Only @gatech.edu addresses can hold a student profile.
create or replace function public.check_student_email() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  if new.user_id is not null and new.kind = 'student' then
    select email into em from auth.users where id = new.user_id;
    if em is null or lower(em) not like '%@gatech.edu' then
      raise exception 'Student profiles need a @gatech.edu email';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_student_email before insert or update of kind on public.profiles
  for each row execute function public.check_student_email();

-- Keeps the signup rule when alumni edit their profile later.
create or replace function public.check_alumni_year() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.kind = 'alumni' and new.grad_year > extract(year from now())::int then
    raise exception 'Alumni graduation year cannot be in the future';
  end if;
  return new;
end $$;
create trigger profiles_alumni_year before update of grad_year on public.profiles
  for each row execute function public.check_alumni_year();

create or replace function public.profile_badges_on_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.award_badge(new.id, case new.kind when 'student' then 'buzz' when 'alumni' then 'alum' end)
  where new.kind in ('student', 'alumni');
  if new.user_id is not null and (select count(*) from public.profiles where user_id is not null) <= 100 then
    perform public.award_badge(new.id, 'og');
  end if;
  return null;
end $$;
create trigger profiles_badges after insert on public.profiles for each row execute function public.profile_badges_on_insert();

create or replace function public.connection_badges() returns trigger
language plpgsql security definer set search_path = public as $$
declare p text;
begin
  if new.status = 'accepted' then
    foreach p in array array[new.requester, new.addressee] loop
      if (select count(*) from public.connected_ids(p)) >= 10 then perform public.award_badge(p, 'connector'); end if;
    end loop;
  end if;
  return null;
end $$;
create trigger connections_badges after insert or update of status on public.connections
  for each row execute function public.connection_badges();

-- ---------- rpc ----------
-- Atomic signup: profile + private row. Students need a @gatech.edu email (trigger above);
-- alumni need student ID, last name and graduation year (self-reported for now).
create or replace function public.create_my_profile(
  p_kind text,
  p_first_name text,
  p_last_name text default '',
  p_grad_year integer default null,
  p_student_id text default null,
  p_city text default null,
  p_college text default null,
  p_major text default '',
  p_headline text default '',
  p_job_title text default '',
  p_company text default '',
  p_interests text[] default '{}'
) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pid text; sid text := nullif(btrim(coalesce(p_student_id, '')), '');
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.profiles where user_id = uid) then raise exception 'You already have a profile'; end if;
  if p_kind is null or p_kind not in ('student', 'alumni') then raise exception 'Pick student or alumni'; end if;
  if coalesce(btrim(p_first_name), '') = '' then raise exception 'Add your first name'; end if;
  if p_kind = 'alumni' then
    if coalesce(btrim(p_last_name), '') = '' or p_grad_year is null or sid is null then
      raise exception 'Alumni sign up with student ID, last name and graduation year';
    end if;
    if p_grad_year > extract(year from now())::int then
      raise exception 'Alumni graduation year cannot be in the future';
    end if;
  end if;
  if sid !~ '^[0-9]{5,12}$' then raise exception 'Student ID should be 5 to 12 digits'; end if;

  insert into public.profiles (user_id, kind, first_name, last_name, grad_year, city, college, major, headline, job_title, company, interests)
  values (uid, p_kind, btrim(p_first_name), btrim(coalesce(p_last_name, '')), p_grad_year, nullif(btrim(p_city), ''), nullif(btrim(p_college), ''),
          btrim(coalesce(p_major, '')), btrim(coalesce(p_headline, '')), btrim(coalesce(p_job_title, '')),
          btrim(coalesce(p_company, '')), coalesce(p_interests, '{}'))
  returning id into pid;
  insert into public.profile_private (profile_id, student_id) values (pid, sid);
  return pid;
end $$;

-- Request a connection. If they already asked you, this accepts. Returns the resulting status.
create or replace function public.connect(p_other text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); st text;
begin
  if me is null then raise exception 'No profile'; end if;
  if p_other = me then raise exception 'You cannot connect with yourself'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then raise exception 'Unknown profile'; end if;
  update public.connections set status = 'accepted', responded_at = now()
    where requester = p_other and addressee = me and status = 'pending'
    returning status into st;
  if st is not null then return st; end if;
  select status into st from public.connections
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  if st is not null then return st; end if;
  insert into public.connections (requester, addressee) values (me, p_other);
  return 'pending';
end $$;

create or replace function public.respond_connection(p_other text, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id();
begin
  if me is null then raise exception 'No profile'; end if;
  if p_accept then
    update public.connections set status = 'accepted', responded_at = now()
      where requester = p_other and addressee = me and status = 'pending';
  else
    delete from public.connections where requester = p_other and addressee = me and status = 'pending';
  end if;
end $$;

create or replace function public.remove_connection(p_other text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id();
begin
  if me is null then raise exception 'No profile'; end if;
  delete from public.connections where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
end $$;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
alter table public.profile_badges enable row level security;
alter table public.connections enable row level security;

-- discoverable only hides people from search/suggestions; authors and chat members must stay resolvable.
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Inserts go through create_my_profile(); kind, user_id and verified_at are not user-editable.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (first_name, last_name, pronouns, avatar_url, headline, bio, job_title, company, industry, city, college, major,
  degree, grad_year, interests, open_to, down_for, availability, prompts, hometown, socials, discoverable, onboarded_at)
  on public.profiles to authenticated;

create policy private_own_read on public.profile_private for select to authenticated using (profile_id = public.my_profile_id());
create policy private_own_update on public.profile_private for update to authenticated
  using (profile_id = public.my_profile_id() and verified_at is null) with check (profile_id = public.my_profile_id());
revoke insert, update, delete on public.profile_private from anon, authenticated;
grant update (student_id) on public.profile_private to authenticated;

create policy badges_owned_read on public.profile_badges for select to authenticated using (true);

create policy connections_read on public.connections for select to authenticated
  using (requester = public.my_profile_id() or addressee = public.my_profile_id());
