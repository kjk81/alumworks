-- Fixes: reading a thread clears its message notifications, and calendar syncs only undo their own cancellations.
set search_path = public, extensions;

-- ---------- inbox ----------
-- Reading a conversation also clears the "X messaged you" notifications it produced.
create or replace function public.mark_thread_read(p_thread text) returns void
language sql security definer set search_path = public as $$
  update public.thread_members set last_read_at = now()
  where thread_id = p_thread and profile_id = public.my_profile_id();
  update public.notifications set is_new = false
  where thread_id = p_thread and profile_id = public.my_profile_id() and is_new;
$$;

-- ---------- calendar sync ----------
-- True when the sync cancelled the event because it left the feed. A sync may revive only those, never an
-- event a host cancelled by hand.
alter table public.events add column sync_cancelled boolean not null default false;
