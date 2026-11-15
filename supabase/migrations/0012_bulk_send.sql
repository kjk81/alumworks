set search_path = public, extensions;

-- ---------- invite caps ----------
-- Every invite path (the invite panel, Directory "Send to all") goes through send_invites, so the caps live here.
create or replace function public.send_invites(p_invitees text[], p_event text default null, p_group text default null, p_message text default '')
returns integer
language plpgsql security definer set search_path = public as $$
declare me text := public.my_profile_id(); aud text; n integer;
begin
  if me is null then raise exception 'No profile'; end if;
  if num_nonnulls(p_event, p_group) <> 1 then raise exception 'Invite to exactly one event or group'; end if;
  if cardinality(coalesce(p_invitees, '{}')) > 50 then raise exception 'Invite up to 50 people at a time'; end if;
  if (select count(*) from public.invites where inviter_id = me and invitee_id is not null and created_at > now() - interval '24 hours')
       + cardinality(coalesce(p_invitees, '{}')) > 300 then
    raise exception 'That would pass today''s limit of 300 invites. Try again tomorrow.';
  end if;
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

-- ---------- bulk sends ----------
-- One row per Directory "Send to all", for the daily limits.
create table public.bulk_sends (
  id bigint generated always as identity primary key,
  sender_id text not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('invite', 'message')),
  event_id text references public.events (id) on delete set null,
  group_id text references public.groups (id) on delete set null,
  recipients integer not null,
  sent integer not null,
  created_at timestamptz not null default now()
);
create index bulk_sends_sender_idx on public.bulk_sends (sender_id, created_at desc);
alter table public.bulk_sends enable row level security;
revoke insert, update, delete on public.bulk_sends from anon, authenticated;
create policy bulk_sends_read on public.bulk_sends for select to authenticated using (sender_id = public.my_profile_id());

-- Invite everyone in p_to to an event or group, or (no target) message each of them directly.
-- p_to is the server's own Directory result for the sender's filters. Invites follow send_invites' audience rules;
-- bulk messages are for alumni and official accounts only. Limits: 50 invitees or 25 message recipients per send,
-- 5 sends and 150 recipients per rolling day. p_dry_run returns the same breakdown without sending, for the confirm step.
create or replace function public.send_bulk(p_to text[], p_event text default null, p_group text default null,
                                            p_message text default '', p_dry_run boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me text := public.my_profile_id();
  is_msg boolean := num_nonnulls(p_event, p_group) = 0;
  cap integer := case when num_nonnulls(p_event, p_group) = 0 then 25 else 50 end;
  body text := btrim(coalesce(p_message, ''));
  to_ids text[]; eligible text[]; aud text; ev public.events;
  n_access integer := 0; n_already integer := 0; sent integer := 0;
  day_sends integer; day_people integer; r text; tid text;
begin
  if me is null then raise exception 'No profile'; end if;
  if num_nonnulls(p_event, p_group) > 1 then raise exception 'Pick one event or one group'; end if;
  select coalesce(array_agg(distinct p.id), '{}') into to_ids from public.profiles p where p.id = any (coalesce(p_to, '{}')) and p.id <> me;
  if cardinality(to_ids) = 0 then raise exception 'No one matches these filters'; end if;

  if is_msg then
    if public.my_kind() = 'student' then
      raise exception 'Messaging everyone at once is for alumni. Invite them to an event or group instead.';
    end if;
    if not p_dry_run and body = '' then raise exception 'Write a message first'; end if;
    if char_length(body) > 2000 then raise exception 'Keep the message under 2,000 characters'; end if;
    eligible := to_ids;
  else
    if char_length(body) > 500 then raise exception 'Keep the note under 500 characters'; end if;
    if p_event is not null then
      if not public.profile_can_see_event(me, p_event) then raise exception 'Event not found'; end if;
      select * into ev from public.events where id = p_event;
      if ev.cancelled_at is not null then raise exception 'This event was cancelled'; end if;
      if ev.starts_at < now() then raise exception 'That event already started'; end if;
      aud := ev.audience;
    else
      if public.group_role(p_group, me) is null then raise exception 'Join the group before inviting people'; end if;
      select audience into aud from public.groups where id = p_group;
    end if;
    select count(*) into n_access from public.profiles p where p.id = any (to_ids) and not public.kind_can_see(p.kind, aud);
    select coalesce(array_agg(p.id), '{}') into eligible
    from public.profiles p
    where p.id = any (to_ids) and public.kind_can_see(p.kind, aud)
      and (p_group is null or not exists (select 1 from public.group_members m where m.group_id = p_group and m.profile_id = p.id))
      and (p_event is null or not exists (select 1 from public.event_attendees a where a.event_id = p_event and a.profile_id = p.id))
      and not exists (select 1 from public.invites i where i.invitee_id = p.id and i.status = 'pending'
                      and i.event_id is not distinct from p_event and i.group_id is not distinct from p_group);
    n_already := cardinality(to_ids) - n_access - cardinality(eligible);
  end if;

  select count(*), coalesce(sum(b.sent), 0) into day_sends, day_people
  from public.bulk_sends b where b.sender_id = me and b.created_at > now() - interval '24 hours';

  if p_dry_run then
    return jsonb_build_object('matched', cardinality(to_ids), 'eligible', cardinality(eligible), 'no_access', n_access,
      'already', n_already, 'cap', cap, 'sends_left', greatest(5 - day_sends, 0), 'people_left', greatest(150 - day_people, 0));
  end if;

  if cardinality(to_ids) > cap then
    raise exception '% people match. Narrow the filters to % or fewer.', cardinality(to_ids), cap;
  end if;
  if day_sends >= 5 then raise exception 'You can send to everyone 5 times a day. Try again tomorrow.'; end if;
  if day_people + cardinality(eligible) > 150 then
    raise exception 'That would pass today''s limit of 150 people (% left). Narrow the filters or try tomorrow.', greatest(150 - day_people, 0);
  end if;
  if cardinality(eligible) = 0 then
    return jsonb_build_object('sent', 0, 'no_access', n_access, 'already', n_already);
  end if;

  if is_msg then
    foreach r in array eligible loop
      tid := public.start_thread(r);
      insert into public.messages (thread_id, sender_id, body) values (tid, me, body);
      sent := sent + 1;
    end loop;
  else
    sent := public.send_invites(eligible, p_event, p_group, body);
  end if;
  insert into public.bulk_sends (sender_id, kind, event_id, group_id, recipients, sent)
  values (me, case when is_msg then 'message' else 'invite' end, p_event, p_group, cardinality(to_ids), sent);
  return jsonb_build_object('sent', sent, 'no_access', n_access, 'already', n_already);
end $$;
revoke execute on function public.send_bulk(text[], text, text, text, boolean) from public, anon;
grant execute on function public.send_bulk(text[], text, text, text, boolean) to authenticated;
