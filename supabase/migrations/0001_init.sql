-- Swarm: alumni network schema. Text ids keep seed data readable (priya, i0, j3).
-- Seed profiles are "unclaimed" (user_id is null); real sign-ups get their own profile row.

create table public.cities (
  code text primary key,
  name text not null,
  lon double precision not null,
  lat double precision not null,
  alumni integer not null default 0
);

create table public.profiles (
  id text primary key default gen_random_uuid()::text,
  user_id uuid unique references auth.users (id) on delete set null,
  kind text not null check (kind in ('student', 'alumni', 'recruiter', 'official')),
  name text not null,
  headline text not null default '',
  company text not null default '',
  city text references public.cities (code),
  grad_year integer,
  major text not null default '',
  interests text[] not null default '{}',
  open_to text[] not null default '{}',
  prompt_q text not null default '',
  prompt_a text not null default '',
  created_at timestamptz not null default now()
);
create index profiles_city_idx on public.profiles (city);
create index profiles_kind_idx on public.profiles (kind);

create table public.items (
  id text primary key,
  kind text not null check (kind in ('event', 'group', 'job')),
  city text not null references public.cities (code),
  title text not null,
  when_text text not null default '',
  n integer not null default 0,
  tag text not null default '',
  by_profile text references public.profiles (id),
  lat double precision not null,
  lng double precision not null
);
create index items_city_idx on public.items (city, kind);

-- going / maybe (events), member (groups), applied (jobs)
create table public.item_responses (
  profile_id text not null references public.profiles (id) on delete cascade,
  item_id text not null references public.items (id) on delete cascade,
  status text not null check (status in ('going', 'maybe', 'member', 'applied')),
  created_at timestamptz not null default now(),
  primary key (profile_id, item_id)
);

create table public.connections (
  a text not null references public.profiles (id) on delete cascade,
  b text not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b)
);

create table public.posts (
  id text primary key default gen_random_uuid()::text,
  by_profile text not null references public.profiles (id),
  kind text not null check (kind in ('announce', 'job', 'group', 'talk')),
  title text not null,
  body text not null,
  aud_label text not null default 'All alumni',
  aud_kind text not null default 'all' check (aud_kind in ('all', 'alumni', 'students')),
  aud_city text references public.cities (code),
  biz boolean not null default false,
  loc text,
  company text,
  job_type text,
  item_id text references public.items (id),
  likes integer not null default 0,
  replies integer not null default 0,
  created_at timestamptz not null default now()
);
create index posts_created_idx on public.posts (created_at desc);

create table public.threads (
  id text primary key default gen_random_uuid()::text,
  box text not null check (box in ('primary', 'business', 'groups')),
  item_id text references public.items (id),
  created_at timestamptz not null default now()
);

create table public.thread_members (
  thread_id text not null references public.threads (id) on delete cascade,
  profile_id text not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default 'epoch',
  primary key (thread_id, profile_id)
);
create index thread_members_profile_idx on public.thread_members (profile_id);

create table public.messages (
  id bigint generated always as identity primary key,
  thread_id text not null references public.threads (id) on delete cascade,
  sender_id text not null references public.profiles (id),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index messages_thread_idx on public.messages (thread_id, created_at);

create table public.notifications (
  id bigint generated always as identity primary key,
  profile_id text not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null default '',
  icon text not null default 'bell',
  item_id text references public.items (id),
  thread_id text references public.threads (id),
  go text,
  is_new boolean not null default true,
  created_at timestamptz not null default now()
);
create index notifications_profile_idx on public.notifications (profile_id, created_at desc);

-- ---------- helpers ----------
create or replace function public.my_profile_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid()
$$;

create or replace function public.is_thread_member(tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.thread_members where thread_id = tid and profile_id = public.my_profile_id())
$$;

-- Only @gatech.edu addresses can claim a student profile.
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

-- ---------- row level security ----------
alter table public.cities enable row level security;
alter table public.profiles enable row level security;
alter table public.items enable row level security;
alter table public.item_responses enable row level security;
alter table public.connections enable row level security;
alter table public.posts enable row level security;
alter table public.threads enable row level security;
alter table public.thread_members enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;

create policy cities_read on public.cities for select to authenticated using (true);
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_insert on public.profiles for insert to authenticated
  with check (user_id = auth.uid() and kind in ('student', 'alumni', 'recruiter'));
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and kind in ('student', 'alumni', 'recruiter'));

create policy items_read on public.items for select to authenticated using (true);
create policy items_insert on public.items for insert to authenticated
  with check (by_profile = public.my_profile_id() and kind in ('event', 'job'));

create policy responses_read on public.item_responses for select to authenticated using (true);
create policy responses_write on public.item_responses for all to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());

create policy connections_own on public.connections for all to authenticated
  using (a = public.my_profile_id()) with check (a = public.my_profile_id());

create policy posts_read on public.posts for select to authenticated using (true);
create policy posts_insert on public.posts for insert to authenticated with check (
  by_profile = public.my_profile_id()
  and exists (select 1 from public.profiles p where p.id = by_profile and p.kind in ('alumni', 'recruiter'))
);

create policy threads_read on public.threads for select to authenticated using (public.is_thread_member(id));
create policy members_read on public.thread_members for select to authenticated using (public.is_thread_member(thread_id));
create policy members_update_own on public.thread_members for update to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());
create policy messages_read on public.messages for select to authenticated using (public.is_thread_member(thread_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = public.my_profile_id() and public.is_thread_member(thread_id));

create policy notifications_own on public.notifications for select to authenticated using (profile_id = public.my_profile_id());
create policy notifications_mark on public.notifications for update to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());

-- ---------- rpc ----------
-- Find or create a 1:1 thread with another profile. Business box = recruiter/job conversations.
create or replace function public.start_thread(other text, in_box text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); tid text;
begin
  if me is null then raise exception 'No profile'; end if;
  select t.id into tid from public.threads t
    join public.thread_members a on a.thread_id = t.id and a.profile_id = me
    join public.thread_members b on b.thread_id = t.id and b.profile_id = other
    where t.box = in_box and t.item_id is null limit 1;
  if tid is null then
    insert into public.threads (box) values (in_box) returning id into tid;
    insert into public.thread_members (thread_id, profile_id) values (tid, me), (tid, other);
  end if;
  return tid;
end $$;

-- Join a group: records membership and adds you to the group chat (created on first join).
create or replace function public.join_group(gid text) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); tid text;
begin
  if me is null then raise exception 'No profile'; end if;
  insert into public.item_responses (profile_id, item_id, status) values (me, gid, 'member')
    on conflict (profile_id, item_id) do update set status = 'member';
  select id into tid from public.threads where item_id = gid and box = 'groups';
  if tid is null then
    insert into public.threads (box, item_id) values ('groups', gid) returning id into tid;
  end if;
  insert into public.thread_members (thread_id, profile_id) values (tid, me) on conflict do nothing;
  update public.items set n = n + 1 where id = gid;
  return tid;
end $$;

-- Mark a thread read for the caller.
create or replace function public.mark_thread_read(tid text) returns void
language sql security definer set search_path = public as $$
  update public.thread_members set last_read_at = now()
  where thread_id = tid and profile_id = public.my_profile_id()
$$;

-- ---------- fan-out ----------
-- "Send to all": a post notifies every matching profile (push/email delivery hangs off this table).
create or replace function public.fan_out_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (profile_id, title, body, icon, item_id, go)
  select p.id, (select name from public.profiles where id = new.by_profile) || ': ' || new.title, left(new.body, 140),
         'send', new.item_id, '/feed'
  from public.profiles p
  where p.id <> new.by_profile
    and p.user_id is not null
    and (new.aud_kind = 'all' or (new.aud_kind = 'students' and p.kind = 'student') or (new.aud_kind = 'alumni' and p.kind = 'alumni'))
    and (new.aud_city is null or p.city = new.aud_city);
  return new;
end $$;
create trigger posts_fan_out after insert on public.posts for each row execute function public.fan_out_post();

create or replace function public.notify_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.threads;
begin
  select * into t from public.threads where id = new.thread_id;
  insert into public.notifications (profile_id, title, body, icon, thread_id)
  select m.profile_id, (select name from public.profiles where id = new.sender_id) || ' messaged you', left(new.body, 140), 'mail', new.thread_id
  from public.thread_members m
  where m.thread_id = new.thread_id and m.profile_id <> new.sender_id and t.box <> 'groups';
  return new;
end $$;
create trigger messages_notify after insert on public.messages for each row execute function public.notify_message();

alter publication supabase_realtime add table public.messages, public.notifications;
