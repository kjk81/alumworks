-- Fixes: calendar ownership, https-only links, join_groups failure reporting, sync queue fairness,
-- and rescheduled series that keep their RSVP'd occurrences.
set search_path = public, extensions;

-- ---------- calendars ----------
-- Moving a calendar into a group needs the same owner/admin rights as adding it there.
drop policy calendars_update on public.external_calendars;
create policy calendars_update on public.external_calendars for update to authenticated
  using (added_by = public.my_profile_id())
  with check (added_by = public.my_profile_id()
              and (group_id is null or public.my_group_role(group_id) in ('owner', 'admin')));

-- Set on every sync attempt, so a feed that keeps failing doesn't stay first in the queue.
alter table public.external_calendars add column last_attempt_at timestamptz;

-- ---------- https-only links ----------
create or replace function public.is_https_url(u text) returns boolean
language sql immutable parallel safe set search_path = public as $$
  select u is null or u ~* '^https://[^\s/?#]+\S*$'
$$;

create or replace function public.https_values(j jsonb) returns boolean
language sql immutable parallel safe set search_path = public as $$
  select not exists (
    select 1 from jsonb_each(coalesce(j, '{}')) e
    where jsonb_typeof(e.value) <> 'string' or not public.is_https_url(e.value #>> '{}')
  )
$$;

alter table public.profiles
  add constraint profiles_avatar_url_https check (public.is_https_url(avatar_url)),
  add constraint profiles_socials_https check (public.https_values(socials));
alter table public.groups add constraint groups_cover_url_https check (public.is_https_url(cover_url));
alter table public.events
  add constraint events_cover_url_https check (public.is_https_url(cover_url)),
  add constraint events_external_url_https check (public.is_https_url(external_url));
alter table public.posts add constraint posts_apply_url_https check (public.is_https_url(apply_url));

-- ---------- join_groups ----------
-- Joins what it can and reports the rest: {joined, failed: [{group_id, error}]}.
drop function public.join_groups(text[]);
create function public.join_groups(p_groups text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g text; n integer := 0; failed jsonb := '[]';
begin
  if public.my_profile_id() is null then raise exception 'No profile'; end if;
  foreach g in array coalesce(p_groups, '{}') loop
    begin
      if public.join_group(g) then n := n + 1; end if;
    exception when others then
      failed := failed || jsonb_build_array(jsonb_build_object('group_id', g, 'error', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('joined', n, 'failed', failed);
end $$;

-- ---------- series reschedules ----------
-- Template edits flow into future occurrences. On a schedule change, empty future occurrences are dropped and
-- regenerated; ones with RSVPs move to the new slot in the same (Sunday-start) week and their attendees are told.
-- If that slot is past, outside starts_on..until, or already taken, the occurrence is cancelled instead.
create or replace function public.series_propagate() returns trigger
language plpgsql security definer set search_path = public as $$
declare ev record; d date; at_ts timestamptz;
begin
  if (new.weekday, new.start_time, new.duration, new.interval_weeks, new.starts_on, new.until, new.tz)
     is distinct from (old.weekday, old.start_time, old.duration, old.interval_weeks, old.starts_on, old.until, old.tz) then
    delete from public.events where series_id = new.id and starts_at > now() and going_count = 0 and maybe_count = 0;
    for ev in
      select id, starts_at from public.events
      where series_id = new.id and starts_at > now() and cancelled_at is null order by starts_at
    loop
      d := (ev.starts_at at time zone old.tz)::date;
      d := d - extract(dow from d)::int + new.weekday;
      at_ts := (d + new.start_time) at time zone new.tz;
      if at_ts > now() and d >= new.starts_on and (new.until is null or d <= new.until)
         and not exists (select 1 from public.events where series_id = new.id and starts_at = at_ts and id <> ev.id) then
        update public.events set starts_at = at_ts, ends_at = at_ts + new.duration where id = ev.id;
        if at_ts <> ev.starts_at then
          perform public.notify(
            p_profile => a.profile_id, p_type => 'event_moved',
            p_title => new.title || ' moved to ' || public.fmt_local(at_ts, new.tz),
            p_body => 'Your RSVP still stands.', p_icon => 'cal', p_actor => new.host_id, p_event => ev.id,
            p_dedupe => 'moved:' || ev.id || ':' || at_ts::text)
          from public.event_attendees a where a.event_id = ev.id;
        end if;
      else
        update public.events set cancelled_at = now() where id = ev.id;
        perform public.notify(
          p_profile => a.profile_id, p_type => 'event_cancelled',
          p_title => new.title || ' on ' || public.fmt_local(ev.starts_at, old.tz) || ' was cancelled',
          p_body => 'The meetup changed its schedule and this date no longer fits.', p_icon => 'cal',
          p_actor => new.host_id, p_event => ev.id, p_dedupe => 'cancelled:' || ev.id)
        from public.event_attendees a where a.event_id = ev.id;
      end if;
    end loop;
  end if;
  update public.events set title = new.title, description = new.description, venue_name = new.venue_name, address = new.address,
    city = new.city, lat = new.lat, lng = new.lng, tags = new.tags, audience = new.audience, visibility = new.visibility,
    group_id = new.group_id
  where series_id = new.id and starts_at > now();
  perform public.materialize_series(new.id);
  return null;
end $$;
