-- Inbox and notifications, plus every cross-cutting side effect (chat membership, notification fan-out).
-- Domain tables (profiles, groups, events, posts) never depend on this file.
set search_path = public, extensions;

create table public.threads (
  id text primary key default gen_random_uuid()::text,
  kind text not null check (kind in ('direct', 'group', 'event')),
  group_id text unique references public.groups (id) on delete cascade,
  event_id text unique references public.events (id) on delete cascade,
  post_id text references public.posts (id) on delete set null, -- a direct chat started from a post (e.g. an opportunity)
  created_at timestamptz not null default now(),
  check ((kind = 'group') = (group_id is not null)),
  check ((kind = 'event') = (event_id is not null))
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
  sender_id text not null references public.profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index messages_thread_idx on public.messages (thread_id, created_at);

-- icon is one of: mail, cal, users, send, bell. dedupe_key makes repeat triggers idempotent per recipient.
create table public.notifications (
  id bigint generated always as identity primary key,
  profile_id text not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  icon text not null default 'bell',
  actor_id text references public.profiles (id) on delete cascade,
  event_id text references public.events (id) on delete cascade,
  group_id text references public.groups (id) on delete cascade,
  post_id text references public.posts (id) on delete cascade,
  thread_id text references public.threads (id) on delete cascade,
  invite_id text references public.invites (id) on delete cascade,
  link text,
  dedupe_key text,
  is_new boolean not null default true,
  created_at timestamptz not null default now()
);
create index notifications_profile_idx on public.notifications (profile_id, created_at desc);
create unique index notifications_dedupe_idx on public.notifications (profile_id, dedupe_key) where dedupe_key is not null;

-- ---------- helpers ----------
create or replace function public.is_thread_member(p_thread text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.thread_members where thread_id = p_thread and profile_id = public.my_profile_id())
$$;

-- The one way notifications get written. Skips unclaimed (seed) profiles and self-notifications.
create or replace function public.notify(
  p_profile text,
  p_type text,
  p_title text,
  p_body text default '',
  p_icon text default 'bell',
  p_actor text default null,
  p_event text default null,
  p_group text default null,
  p_post text default null,
  p_thread text default null,
  p_invite text default null,
  p_link text default null,
  p_dedupe text default null
) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (profile_id, type, title, body, icon, actor_id, event_id, group_id, post_id, thread_id, invite_id, link, dedupe_key)
  select p_profile, p_type, p_title, coalesce(p_body, ''), p_icon, p_actor, p_event, p_group, p_post, p_thread, p_invite, p_link, p_dedupe
  where p_profile is distinct from p_actor
    and exists (select 1 from public.profiles where id = p_profile and user_id is not null)
  on conflict (profile_id, dedupe_key) where dedupe_key is not null do nothing
$$;

-- Adds a profile to the group or event chat, creating the thread on first use. Returns the thread id.
create or replace function public.ensure_thread_member(p_kind text, p_ref text, p_profile text) returns text
language plpgsql security definer set search_path = public as $$
declare tid text;
begin
  select id into tid from public.threads where (p_kind = 'group' and group_id = p_ref) or (p_kind = 'event' and event_id = p_ref);
  if tid is null then
    insert into public.threads (kind, group_id, event_id)
    values (p_kind, case when p_kind = 'group' then p_ref end, case when p_kind = 'event' then p_ref end)
    on conflict do nothing returning id into tid;
    if tid is null then
      select id into tid from public.threads where (p_kind = 'group' and group_id = p_ref) or (p_kind = 'event' and event_id = p_ref);
    end if;
  end if;
  insert into public.thread_members (thread_id, profile_id) values (tid, p_profile) on conflict do nothing;
  return tid;
end $$;

create or replace function public.drop_thread_member(p_kind text, p_ref text, p_profile text) returns void
language sql security definer set search_path = public as $$
  delete from public.thread_members m using public.threads t
  where m.thread_id = t.id and m.profile_id = p_profile
    and ((p_kind = 'group' and t.group_id = p_ref) or (p_kind = 'event' and t.event_id = p_ref))
$$;

revoke execute on function public.notify(text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.ensure_thread_member(text, text, text) from public, anon, authenticated;
revoke execute on function public.drop_thread_member(text, text, text) from public, anon, authenticated;

create or replace function public.slugify(s text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(lower(coalesce(s, '')), '[^a-z0-9]+', '-', 'g'), '-')
$$;

-- ---------- chat membership ----------
create or replace function public.on_group_member_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.ensure_thread_member('group', new.group_id, new.profile_id);
  elsif tg_op = 'DELETE' then
    perform public.drop_thread_member('group', old.group_id, old.profile_id);
  end if;
  return null;
end $$;
create trigger group_members_chat after insert or delete on public.group_members
  for each row execute function public.on_group_member_change();

-- Going -> join the event chat and tell your connections ("Priya is going to X"). Not going -> leave the chat.
create or replace function public.on_attendee_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare e public.events; who text;
begin
  if tg_op = 'DELETE' then
    if old.status = 'going' then perform public.drop_thread_member('event', old.event_id, old.profile_id); end if;
    return null;
  end if;
  if new.status = 'going' then
    if tg_op = 'UPDATE' and old.status = 'going' then return null; end if;
    perform public.ensure_thread_member('event', new.event_id, new.profile_id);
    select * into e from public.events where id = new.event_id;
    if e.starts_at < now() or e.cancelled_at is not null then return null; end if;
    select name into who from public.profiles where id = new.profile_id;
    perform public.notify(
      p_profile => c, p_type => 'friend_going', p_title => who || ' is going to ' || e.title,
      p_body => public.fmt_local(e.starts_at, (select tz from public.cities where code = e.city)) || '. Want to join?',
      p_icon => 'cal', p_actor => new.profile_id, p_event => e.id, p_dedupe => 'friend_going:' || e.id)
    from public.connected_ids(new.profile_id) c
    where not exists (select 1 from public.event_attendees a where a.event_id = e.id and a.profile_id = c)
      and public.profile_can_see_event(c, e.id);
  elsif tg_op = 'UPDATE' and old.status = 'going' then
    perform public.drop_thread_member('event', new.event_id, new.profile_id);
  end if;
  return null;
end $$;
create trigger attendees_side_effects after insert or update of status or delete on public.event_attendees
  for each row execute function public.on_attendee_change();

-- "10 Yellow Jackets are headed to X. Sat 3:30 PM. Want to join?" when an event crosses a going threshold.
-- Sent once per event to group members, pending invitees, and nearby people with matching interests.
create or replace function public.on_event_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
declare t integer;
begin
  select max(x) into t from unnest(array[5, 10, 25, 50, 100]) x where old.going_count < x and new.going_count >= x;
  if t is null or new.cancelled_at is not null or new.starts_at < now() then return null; end if;
  perform public.notify(
    p_profile => p.id, p_type => 'event_buzz', p_title => new.going_count || ' Yellow Jackets are headed to ' || new.title,
    p_body => public.fmt_local(new.starts_at, (select tz from public.cities where code = new.city)) || '. Want to join?',
    p_icon => 'users', p_event => new.id, p_dedupe => 'event_buzz:' || new.id)
  from public.profiles p
  where p.user_id is not null
    and not exists (select 1 from public.event_attendees a where a.event_id = new.id and a.profile_id = p.id)
    and public.profile_can_see_event(p.id, new.id)
    and (
      (new.group_id is not null and public.group_role(new.group_id, p.id) is not null)
      or exists (select 1 from public.invites i where i.event_id = new.id and i.invitee_id = p.id and i.status = 'pending')
      or (p.city = new.city and (p.interests && new.tags or p.down_for && new.tags))
    );
  return null;
end $$;
create trigger events_milestone after update of going_count on public.events
  for each row execute function public.on_event_milestone();

-- ---------- social notifications ----------
create or replace function public.on_invite_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; what text;
begin
  what := coalesce((select title from public.events where id = coalesce(new.event_id, old.event_id)),
                   (select name from public.groups where id = coalesce(new.group_id, old.group_id)));
  if tg_op = 'INSERT' and new.invitee_id is not null then
    select name into who from public.profiles where id = new.inviter_id;
    perform public.notify(
      p_profile => new.invitee_id, p_type => 'invite', p_title => who || ' invited you to ' || what,
      p_body => new.message, p_icon => case when new.event_id is not null then 'cal' else 'users' end,
      p_actor => new.inviter_id, p_event => new.event_id, p_group => new.group_id, p_invite => new.id);
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status <> 'accepted' and new.invitee_id is not null then
    select name into who from public.profiles where id = new.invitee_id;
    perform public.notify(
      p_profile => new.inviter_id, p_type => 'invite_accepted', p_title => who || ' accepted your invite to ' || what,
      p_icon => 'users', p_actor => new.invitee_id, p_event => new.event_id, p_group => new.group_id, p_invite => new.id);
  end if;
  return null;
end $$;
create trigger invites_notify after insert or update of status on public.invites
  for each row execute function public.on_invite_change();

create or replace function public.on_connection_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; shared text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select name into who from public.profiles where id = new.requester;
    select string_agg(coalesce(i.label, s), ', ' order by coalesce(i.label, s)) into shared
      from public.profiles a, public.profiles b, unnest(public.overlap(a.interests, b.interests)) s
      left join public.interests i on i.slug = s
      where a.id = new.requester and b.id = new.addressee;
    perform public.notify(
      p_profile => new.addressee, p_type => 'connection_request', p_title => who || ' wants to connect',
      p_body => coalesce('You both like ' || shared, ''),
      p_icon => 'users', p_actor => new.requester, p_link => '/directory');
  elsif new.status = 'accepted' and (tg_op = 'INSERT' or old.status <> 'accepted') then
    select name into who from public.profiles where id = new.addressee;
    perform public.notify(
      p_profile => new.requester, p_type => 'connection_accepted', p_title => who || ' accepted your connection',
      p_icon => 'users', p_actor => new.addressee, p_link => '/directory');
  end if;
  return null;
end $$;
create trigger connections_notify after insert or update of status on public.connections
  for each row execute function public.on_connection_change();

create or replace function public.on_badge_awarded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(
    p_profile => new.profile_id, p_type => 'badge',
    p_title => 'You earned the ' || (select name from public.badges where code = new.badge) || ' badge',
    p_body => (select description from public.badges where code = new.badge), p_link => '/profile',
    p_dedupe => 'badge:' || new.badge);
  return null;
end $$;
create trigger badges_notify after insert on public.profile_badges for each row execute function public.on_badge_awarded();

-- ---------- feed fan-out ----------
-- Announcements reach their audience; opportunities reach people whose open_to matches; looking-for-people
-- reaches nearby people into that activity; group posts reach the group. Plain discussions don't notify.
create or replace function public.fan_out_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.profiles; want text[]; act text := public.slugify(new.activity); place text;
begin
  select * into a from public.profiles where id = new.author_id;
  want := case new.opp_type when 'mentorship' then array['mentoring', 'mentorship'] when 'referral' then array['referrals', 'referral']
                            else array[new.opp_type] end;
  place := coalesce(new.city, a.city);
  perform public.notify(
    p_profile => p.id, p_type => 'post', p_title => a.name || ': ' || new.title, p_body => left(new.body, 140),
    p_icon => 'send', p_actor => new.author_id, p_event => new.event_id, p_group => new.group_id, p_post => new.id,
    p_link => '/feed', p_dedupe => 'post:' || new.id)
  from public.profiles p
  where p.user_id is not null
    and public.kind_can_see(p.kind, new.audience)
    and (new.group_id is null or public.group_role(new.group_id, p.id) is not null)
    and case
      when new.group_id is not null then true
      when new.kind = 'announcement' then new.city is null or p.city = new.city
      when new.kind = 'opportunity' then p.open_to && want
      when new.kind = 'lfg' then p.city = place and act <> '' and (act = any (p.interests) or act = any (p.down_for))
      else false
    end;
  return null;
end $$;
create trigger posts_fan_out after insert on public.posts for each row execute function public.fan_out_post();

create or replace function public.on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; po public.posts; parent_author text;
begin
  select name into who from public.profiles where id = new.author_id;
  select * into po from public.posts where id = new.post_id;
  perform public.notify(
    p_profile => po.author_id, p_type => 'comment', p_title => who || ' replied to ' || po.title, p_body => left(new.body, 140),
    p_icon => 'mail', p_actor => new.author_id, p_post => po.id, p_link => '/feed');
  if new.parent_id is not null then
    select author_id into parent_author from public.post_comments where id = new.parent_id;
    if parent_author is distinct from po.author_id then
      perform public.notify(
        p_profile => parent_author, p_type => 'comment', p_title => who || ' replied to your comment', p_body => left(new.body, 140),
        p_icon => 'mail', p_actor => new.author_id, p_post => po.id, p_link => '/feed');
    end if;
  end if;
  return null;
end $$;
create trigger comments_notify after insert on public.post_comments for each row execute function public.on_comment();

create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  select kind into k from public.threads where id = new.thread_id;
  if k <> 'direct' then return null; end if;
  perform public.notify(
    p_profile => m.profile_id, p_type => 'message',
    p_title => (select name from public.profiles where id = new.sender_id) || ' messaged you', p_body => left(new.body, 140),
    p_icon => 'mail', p_actor => new.sender_id, p_thread => new.thread_id)
  from public.thread_members m
  where m.thread_id = new.thread_id and m.profile_id <> new.sender_id;
  return null;
end $$;
create trigger messages_notify after insert on public.messages for each row execute function public.on_message();

-- ---------- rpc ----------
-- Find or create the 1:1 thread with another profile (optionally noting the post it started from).
create or replace function public.start_thread(p_other text, p_post text default null) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); tid text;
begin
  if me is null then raise exception 'No profile'; end if;
  if p_other = me then raise exception 'You cannot message yourself'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then raise exception 'Unknown profile'; end if;
  if p_post is not null and not public.profile_can_see_post(me, p_post) then raise exception 'Post not found'; end if;
  select t.id into tid from public.threads t
    join public.thread_members a on a.thread_id = t.id and a.profile_id = me
    join public.thread_members b on b.thread_id = t.id and b.profile_id = p_other
    where t.kind = 'direct' limit 1;
  if tid is null then
    insert into public.threads (kind, post_id) values ('direct', p_post) returning id into tid;
    insert into public.thread_members (thread_id, profile_id) values (tid, me), (tid, p_other);
  end if;
  return tid;
end $$;

create or replace function public.mark_thread_read(p_thread text) returns void
language sql security definer set search_path = public as $$
  update public.thread_members set last_read_at = now()
  where thread_id = p_thread and profile_id = public.my_profile_id()
$$;

create or replace function public.mark_notifications_read(p_ids bigint[] default null) returns void
language sql security definer set search_path = public as $$
  update public.notifications set is_new = false
  where profile_id = public.my_profile_id() and is_new and (p_ids is null or id = any (p_ids))
$$;

-- ---------- row level security ----------
alter table public.threads enable row level security;
alter table public.thread_members enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;

create policy threads_read on public.threads for select to authenticated using (public.is_thread_member(id));
create policy thread_members_read on public.thread_members for select to authenticated using (public.is_thread_member(thread_id));
create policy messages_read on public.messages for select to authenticated using (public.is_thread_member(thread_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = public.my_profile_id() and public.is_thread_member(thread_id));
create policy notifications_read on public.notifications for select to authenticated using (profile_id = public.my_profile_id());

revoke insert, update, delete on public.threads, public.thread_members, public.notifications from anon, authenticated;
revoke insert, update, delete on public.messages from anon, authenticated;
grant insert (thread_id, sender_id, body) on public.messages to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.notifications;
  end if;
end $$;
