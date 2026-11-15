-- Feed: opportunities (alumni postings), discussions, "looking for people to ___ with", announcements.
set search_path = public, extensions;

create table public.posts (
  id text primary key default gen_random_uuid()::text,
  author_id text not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('opportunity', 'discussion', 'lfg', 'announcement')),
  title text not null check (length(btrim(title)) between 1 and 200),
  body text not null default '' check (length(body) <= 10000),
  audience text not null default 'all' check (audience in ('all', 'student', 'alumni')),
  city text references public.cities (code) on update cascade,
  group_id text references public.groups (id) on delete cascade, -- posted inside a group (members only)
  event_id text references public.events (id) on delete set null, -- about an event
  -- opportunity
  opp_type text check (opp_type in ('full-time', 'internship', 'co-op', 'part-time', 'contract', 'mentorship', 'referral', 'volunteer', 'other')),
  company text,
  location_text text,
  remote boolean not null default false,
  apply_url text,
  expires_at timestamptz,
  -- looking for people
  activity text,
  happens_at timestamptz,
  like_count integer not null default 0,
  comment_count integer not null default 0,
  in_count integer not null default 0,
  interested_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', coalesce(company, '') || ' ' || coalesce(activity, '') || ' ' || coalesce(location_text, '')), 'B') ||
    setweight(to_tsvector('english', body), 'C')
  ) stored,
  check (kind <> 'opportunity' or opp_type is not null)
);
create index posts_created_idx on public.posts (created_at desc);
create index posts_kind_idx on public.posts (kind, created_at desc);
create index posts_group_idx on public.posts (group_id, created_at desc);
create index posts_author_idx on public.posts (author_id);
create index posts_search_idx on public.posts using gin (search);
create trigger posts_updated_at before update on public.posts for each row execute function public.set_updated_at();

create table public.post_comments (
  id bigint generated always as identity primary key,
  post_id text not null references public.posts (id) on delete cascade,
  author_id text not null references public.profiles (id) on delete cascade,
  parent_id bigint references public.post_comments (id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index post_comments_post_idx on public.post_comments (post_id, created_at);
create trigger comments_count after insert or delete on public.post_comments
  for each row execute function public.maintain_count('posts', 'post_id', 'comment_count');

-- Replies are one level deep and must belong to the same post.
create or replace function public.check_comment_parent() returns trigger
language plpgsql set search_path = public as $$
declare pp text; ppar bigint;
begin
  if new.parent_id is not null then
    select post_id, parent_id into pp, ppar from public.post_comments where id = new.parent_id;
    if pp is distinct from new.post_id then raise exception 'Reply must be on the same post'; end if;
    if ppar is not null then new.parent_id := ppar; end if;
  end if;
  return new;
end $$;
create trigger comments_parent before insert on public.post_comments for each row execute function public.check_comment_parent();

-- like (any post), in ("I'm in" on looking-for-people), interested (opportunities).
create table public.post_reactions (
  post_id text not null references public.posts (id) on delete cascade,
  profile_id text not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('like', 'in', 'interested')),
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id, kind)
);
create index post_reactions_profile_idx on public.post_reactions (profile_id, kind);
create trigger reactions_like_count after insert or delete on public.post_reactions
  for each row execute function public.maintain_count('posts', 'post_id', 'like_count', 'kind', 'like');
create trigger reactions_in_count after insert or delete on public.post_reactions
  for each row execute function public.maintain_count('posts', 'post_id', 'in_count', 'kind', 'in');
create trigger reactions_interested_count after insert or delete on public.post_reactions
  for each row execute function public.maintain_count('posts', 'post_id', 'interested_count', 'kind', 'interested');

create or replace function public.profile_can_see_post(p_profile text, p_post text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts po left join public.profiles v on v.id = p_profile
    where po.id = p_post and (
      po.author_id = p_profile
      or (public.kind_can_see(v.kind, po.audience) and (po.group_id is null or public.group_role(po.group_id, p_profile) is not null))
    )
  )
$$;

create or replace function public.can_see_post(p_post text) returns boolean
language sql stable set search_path = public as $$
  select public.profile_can_see_post(public.my_profile_id(), p_post)
$$;

-- Posting rules: everyone can post discussions and looking-for-people; alumni (and the official account)
-- can also post opportunities and announcements. Audience is 'all' or your own kind.
create or replace function public.can_post(p_kind text, p_audience text, p_group text) returns boolean
language sql stable set search_path = public as $$
  select public.my_profile_id() is not null
    and public.can_see_audience(p_audience)
    and (p_kind in ('discussion', 'lfg') or public.my_kind() in ('alumni', 'official'))
    and (p_group is null or public.my_group_role(p_group) is not null)
$$;

alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reactions enable row level security;

-- Counters and timestamps are server-owned: a forged created_at would pin a post to the top of the feed.
revoke insert, update on public.posts from anon, authenticated;
revoke insert on public.post_comments, public.post_reactions from anon, authenticated;
grant insert (author_id, kind, title, body, audience, city, group_id, event_id, opp_type, company, location_text, remote, apply_url,
  expires_at, activity, happens_at) on public.posts to authenticated;
grant insert (post_id, author_id, parent_id, body) on public.post_comments to authenticated;
grant insert (post_id, profile_id, kind) on public.post_reactions to authenticated;
grant update (title, body, audience, city, event_id, opp_type, company, location_text, remote, apply_url, expires_at, activity, happens_at)
  on public.posts to authenticated;

create policy posts_read on public.posts for select to authenticated
  using (author_id = public.my_profile_id()
         or (public.can_see_audience(audience) and (group_id is null or public.my_group_role(group_id) is not null)));
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = public.my_profile_id() and public.can_post(kind, audience, group_id));
create policy posts_update on public.posts for update to authenticated
  using (author_id = public.my_profile_id()) with check (public.can_post(kind, audience, group_id));
create policy posts_delete on public.posts for delete to authenticated using (author_id = public.my_profile_id());

create policy comments_read on public.post_comments for select to authenticated using (public.can_see_post(post_id));
create policy comments_insert on public.post_comments for insert to authenticated
  with check (author_id = public.my_profile_id() and public.can_see_post(post_id));
create policy comments_delete on public.post_comments for delete to authenticated using (author_id = public.my_profile_id());

create policy reactions_read on public.post_reactions for select to authenticated using (public.can_see_post(post_id));
create policy reactions_insert on public.post_reactions for insert to authenticated
  with check (profile_id = public.my_profile_id() and public.can_see_post(post_id));
create policy reactions_delete on public.post_reactions for delete to authenticated using (profile_id = public.my_profile_id());
