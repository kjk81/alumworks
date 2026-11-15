-- Anyone signed in can start a group (interest-based "instant groups"); the creator joins via join_group().
drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated
  with check (by_profile = public.my_profile_id() and kind in ('event', 'group', 'job'));

-- Move a 1:1 thread between the Primary and Business inboxes (members only).
create or replace function public.set_thread_box(tid text, b text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if b not in ('primary', 'business') then raise exception 'Bad box'; end if;
  if not public.is_thread_member(tid) then raise exception 'Not a member'; end if;
  update public.threads set box = b where id = tid and box <> 'groups';
end $$;

-- Let a signed-in user update their own profile row's interests/availability fields through RLS (already allowed
-- by profiles_update); nothing else to add. Realtime for threads isn't needed: boxes are re-read on load.

-- Availability grid ("Tue-eve", "Sat-am", ...) shown on profiles.
alter table public.profiles add column if not exists availability text[] not null default '{}';
