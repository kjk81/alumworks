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
-- GENERATED by scripts/gen-seed.mjs from src/lib/seed.ts. Do not edit by hand.

truncate public.notifications, public.messages, public.thread_members, public.threads, public.posts, public.connections, public.item_responses, public.items, public.profiles, public.cities cascade;

insert into public.cities (code,name,lon,lat,alumni) values
('ATL','Atlanta',-84.39,33.75,3400),
('SFO','Bay Area',-122.3,37.7,2100),
('NYC','New York',-74,40.71,1800),
('SEA','Seattle',-122.33,47.6,900),
('LAX','Los Angeles',-118.24,34.05,640),
('AUS','Austin',-97.74,30.27,700),
('DCA','Arlington, VA',-77.1,38.88,600),
('CHI','Chicago',-87.63,41.88,520),
('BOS','Boston',-71.06,42.36,450),
('CLT','Charlotte',-80.84,35.23,420),
('DEN','Denver',-104.99,39.74,380),
('TOR','Toronto',-79.38,43.65,310),
('MIA','Miami',-80.19,25.77,260),
('VAN','Vancouver',-123.12,49.28,190);

insert into public.profiles (id,kind,name,headline,company,city,grad_year,major,interests,open_to,prompt_q,prompt_a) values
('ar','official','Alumni Relations','Official account','','ATL',null,'',array[]::text[],array[]::text[],'',''),
('priya','alumni','Priya Raman','Perception Lead','Helio Robotics','SEA',2018,'Computer Science',array['Robotics','Tennis','Hiking']::text[],array['Mentoring','Coffee']::text[],'Best GT memory','Finishing a robotics demo at 3 AM and watching it work on the first try.'),
('dana','alumni','Dana Whitfield','Talent Partner','Helio Robotics','SEA',2012,'Industrial Engineering',array['Running','Food']::text[],array['Hiring']::text[],'Hot take','Your portfolio matters more than your GPA.'),
('marcus','alumni','Marcus Bell','Policy Analyst','Northwind Labs','DCA',2015,'Public Policy',array['Board games','Hiking']::text[],array['Mentoring']::text[],'Two truths and a lie','I have visited 31 national parks. I never failed a class. I once won a hot dog contest.'),
('sam','alumni','Sam Ortiz','Engineering Manager','Brightloop','TOR',2013,'Computer Science',array['Climbing','Founders']::text[],array['Hiring','Coffee']::text[],'I will always reply to','A short message that says exactly what you want to learn.'),
('lena','alumni','Lena Park','Founder and CEO','Cobalt Health','SFO',2016,'Biomedical Engineering',array['Founders','Running']::text[],array['Mentoring','Investing']::text[],'Best advice I got','Ship the ugly version on Friday.'),
('omar','alumni','Omar Haddad','Quant Researcher','Meridian Capital','NYC',2017,'Mathematics',array['Board games','Tennis']::text[],array['Coffee']::text[],'Ask me about','Why most backtests lie, and how to catch them.'),
('jules','alumni','Jules Moreau','Product Designer','Brightloop','AUS',2020,'Industrial Design',array['Food','Photography']::text[],array['Mentoring']::text[],'Best GT memory','Studio all-nighters with takeout on the floor.'),
('nina','alumni','Nina Kowalski','Hardware Engineer','Orbital Works','DEN',2019,'Electrical Engineering',array['Climbing','Hiking']::text[],array['Coffee','Hiring']::text[],'Two truths and a lie','I soldered my first board at 11. I hate mountains. I speak three languages.'),
('theo','alumni','Theo Grant','Data Scientist','Cobalt Health','BOS',2021,'Computer Science',array['Running','Robotics']::text[],array['Mentoring']::text[],'Hot take','Clean data beats a clever model.'),
('aisha','alumni','Aisha Bello','Staff Engineer','Northwind Labs','ATL',2011,'Computer Science',array['Tennis','Founders']::text[],array['Mentoring','Hiring']::text[],'Ask me about','Growing from junior to staff without switching companies.'),
('ben','alumni','Ben Carter','Associate','Meridian Capital','CLT',2014,'Business',array['Tennis','Food']::text[],array['Coffee']::text[],'I will always reply to','Anyone asking about Charlotte restaurants.'),
('mei','alumni','Mei Lin','Research Scientist','Helio Robotics','VAN',2020,'Computer Science',array['Robotics','Hiking']::text[],array['Mentoring','Coffee']::text[],'Best advice I got','Read the appendix. The real experiments live there.'),
('carlos','alumni','Carlos Vega','Founder','Tidewater Labs','MIA',2018,'Computer Science',array['Founders','Surf']::text[],array['Investing','Coffee']::text[],'Hot take','Your first ten customers are your real cofounders.'),
('hana','alumni','Hana Sato','Producer','Lumen Studios','LAX',2016,'Digital Media',array['Photography','Food']::text[],array['Mentoring']::text[],'Best GT memory','Filming a short on North Avenue at sunrise.'),
('s1','student','Riley Chen','Student','Georgia Tech','ATL',2027,'Computer Science',array['Robotics','Climbing']::text[],array['Internship','Mentoring']::text[],'Best project','A rover that maps dorm hallways. It still gets lost.'),
('s2','student','Amara Okafor','Student','Georgia Tech','ATL',2027,'Industrial Engineering',array['Running','Founders']::text[],array['Internship']::text[],'Ask me about','Optimizing campus shuttle routes with real ridership data.'),
('s3','student','Kai Nakamura','Student','Georgia Tech','ATL',2028,'Electrical Engineering',array['Tennis','Robotics']::text[],array['Co-op','Mentoring']::text[],'Two truths and a lie','I built a drone at 15. I hate coffee. I ran a marathon.'),
('s4','student','Sofia Reyes','Student','Georgia Tech','ATL',2027,'Computer Science',array['Board games','Hiking']::text[],array['Full-time']::text[],'Best project','A study-group matcher that 400 students actually used.'),
('s5','student','Ethan Brooks','Student','Georgia Tech','ATL',2028,'Business',array['Food','Founders']::text[],array['Internship','Mentoring']::text[],'Hot take','Talk to ten customers before writing one line of code.'),
('s6','student','Mina Kapoor','Student','Georgia Tech','ATL',2029,'Biomedical Engineering',array['Hiking','Running']::text[],array['Mentoring']::text[],'Ask me about','Why wearable sensors disagree with each other.');

insert into public.items (id,kind,city,title,when_text,n,tag,by_profile,lat,lng) values
('i0','event','ATL','GT Alumni Night on the Beltline','Fri Nov 20 · 6:30 PM',212,'social',null,33.8917,-84.1453),
('i1','event','ATL','Founders Fireside: Tech Square to Series A','Tue Dec 1 · 7:00 PM',96,'founders',null,33.9666,-84.4462),
('i2','event','ATL','Resume Review Night with Alumni','Thu Dec 3 · 6:00 PM',148,'career',null,33.8249,-84.6909),
('i3','group','ATL','GT Tennis · Atlanta','14 members · 3 new today',14,'tennis',null,33.6083,-84.6347),
('i4','group','ATL','Atlanta Climbing Crew','48 members · active',48,'climbing',null,33.5334,-84.3338),
('i5','event','SFO','Bay Area Robotics Meetup','Sat Nov 21 · 4:00 PM',188,'robotics',null,37.8417,-122.0553),
('i6','event','SFO','Yellow Jacket Brunch, Mission','Sun Nov 22 · 11:00 AM',74,'social',null,37.8683,-122.5061),
('i7','group','SFO','Bay Area Founders','321 members · active',321,'founders',null,37.5583,-122.5447),
('i8','event','NYC','Finance Alumni Panel','Mon Nov 23 · 6:30 PM',132,'career',null,40.8517,-73.7553),
('i9','event','NYC','Rooftop Mixer, Brooklyn','Fri Nov 20 · 7:00 PM',167,'social',null,40.8783,-74.2061),
('i10','group','NYC','NYC Running Club','86 members · Sat 8 AM',86,'running',null,40.5683,-74.2447),
('i11','event','SEA','Seattle GT Mixer','Fri Nov 20 · 6:30 PM',124,'social',null,47.7417,-122.0853),
('i12','event','SEA','Cloud Careers Coffee','Sat Dec 5 · 10:00 AM',41,'career',null,47.8038,-122.4504),
('i13','group','SEA','PNW Hikers','102 members · active',102,'hiking',null,47.5842,-122.6492),
('i14','event','AUS','Taco Night, East Austin','Wed Nov 25 · 6:00 PM',88,'food',null,30.4117,-97.4953),
('i15','event','AUS','Hardware Hack Night','Fri Dec 4 · 7:00 PM',57,'robotics',null,30.4383,-97.9461),
('i16','group','AUS','Austin Board Games','39 members · Thu nights',39,'board games',null,30.1283,-97.9847),
('i17','event','BOS','Biotech x GT Panel','Thu Dec 3 · 6:00 PM',63,'career',null,42.5017,-70.8153),
('i18','group','BOS','Boston Rowing','27 members',27,'rowing',null,42.4349,-71.3609),
('i19','event','DCA','Virginia Alumni Holiday Social','Sun Dec 13 · 3:00 PM',109,'social',null,39.0217,-76.8553),
('i20','event','DCA','Policy and Tech Breakfast','Fri Nov 20 · 8:00 AM',38,'career',null,39.0483,-77.3061),
('i21','group','DCA','DMV Tech Policy','64 members',64,'policy',null,38.7383,-77.3447),
('i22','event','CHI','Chicago Winter Warm-up','Sun Dec 6 · 2:00 PM',72,'social',null,42.0217,-87.3853),
('i23','group','CHI','Chicago Foodies','58 members',58,'food',null,41.7383,-87.8747),
('i24','event','LAX','LA Creative Tech Night','Fri Nov 20 · 7:00 PM',96,'career',null,34.1917,-117.9953),
('i25','group','LAX','LA Surf and Code','33 members',33,'surf',null,33.9083,-118.4847),
('i26','event','DEN','Ski Trip Planning Night','Mon Nov 30 · 6:00 PM',52,'social',null,39.8817,-104.7453),
('i27','group','DEN','Denver Climbers','41 members',41,'climbing',null,39.8149,-105.2909),
('i28','event','CLT','Banking Breakfast','Wed Nov 25 · 8:00 AM',44,'career',null,35.3717,-80.5953),
('i29','group','CLT','Carolinas Alumni','120 members',120,'social',null,35.0883,-81.0847),
('i30','event','MIA','Startup Sunset','Sat Dec 5 · 6:00 PM',49,'founders',null,25.9117,-79.9453),
('i31','event','TOR','Toronto GT Meetup','Sun Nov 22 · 2:00 PM',58,'social',null,43.7917,-79.1353),
('i32','group','TOR','Canadian Jackets','201 members · active',201,'social',null,43.7249,-79.6809),
('i33','event','VAN','Coffee and Careers','Sat Nov 21 · 10:00 AM',33,'career',null,49.4217,-122.8753),
('i34','group','VAN','Pacific Jackets','76 members',76,'hiking',null,49.1383,-123.3647),
('j0','job','ATL','Backend Intern · Northwind Labs','Summer 2027 · Internship',41,'internship','aisha',33.6751,-84.0891),
('j1','job','NYC','Quant Research Intern · Meridian Capital','Summer 2027 · Internship',88,'internship','omar',40.5417,-73.7939),
('j2','job','SFO','Data Intern · Cobalt Health','Summer 2027 · Internship',52,'internship','lena',37.5317,-122.0939),
('j3','job','SEA','ML Intern · Helio Robotics','Summer 2027 · Internship',67,'internship','dana',47.3864,-122.4068),
('j4','job','TOR','Backend Engineer, New Grad · Brightloop','Starts 2028 · Full-time',35,'full-time','sam',43.4334,-79.3238),
('j5','job','DEN','Mechatronics Co-op · Orbital Works','Summer 2027 · Co-op',29,'co-op','nina',39.5234,-104.9338),
('j6','job','DCA','Policy Fellow · Northwind Labs','Fall 2027 · Full-time',18,'full-time','marcus',38.7117,-76.8939),
('j7','job','SEA','Robotics Mentorship Cohort · Priya Raman','Starts Jan 2027 · Mentorship',14,'mentorship','priya',47.4838,-122.0583),
('j8','job','BOS','Data Science Mentorship · Theo Grant','Rolling · Mentorship',9,'mentorship','theo',42.1434,-71.0038),
('j9','job','AUS','Product Design Mentorship · Jules Moreau','Rolling · Mentorship',11,'mentorship','jules',30.1017,-97.5339);

insert into public.threads (id,box,item_id) values
('tg-i3','groups','i3'),
('tg-i4','groups','i4'),
('tg-i7','groups','i7'),
('tg-i10','groups','i10'),
('tg-i13','groups','i13'),
('tg-i16','groups','i16'),
('tg-i18','groups','i18'),
('tg-i21','groups','i21'),
('tg-i23','groups','i23'),
('tg-i25','groups','i25'),
('tg-i27','groups','i27'),
('tg-i29','groups','i29'),
('tg-i32','groups','i32'),
('tg-i34','groups','i34');

insert into public.posts (id,by_profile,kind,title,body,aud_label,aud_kind,aud_city,biz,loc,company,job_type,item_id,likes,replies,created_at) values
('p1','ar','announce','Winter break meetups are open','Pick a city, pick a date, and the organizer gets a room and a headcount tool. 14 cities are live.','All alumni','alumni',null,false,null,null,null,null,41,0,now() - interval '2 hours'),
('p2','dana','job','ML Intern, Summer 2027 · Helio Robotics','Seattle, hybrid. Alumni referral welcome. Message me directly, no portal and no resume black hole.','Students and recent grads','students',null,true,'Seattle','Helio Robotics','Internship',null,67,0,now() - interval '5 hours'),
('p3','marcus','group','Virginia Alumni Holiday Social crew','Looking for six people to help run the December social. You pick the playlist.','Sent to alumni in Virginia','alumni','DCA',false,null,null,null,'i19',23,0,now() - interval '1 days'),
('p4','priya','talk','What did your first year after GT actually look like?','Mine involved three apartments and one very loud printer. Share yours, students are reading.','All alumni','alumni',null,false,null,null,null,null,112,38,now() - interval '1 days'),
('p5','sam','job','Backend Engineer, New Grad · Brightloop','Toronto. We read every message that starts with a project, not a resume.','Students and recent grads','students',null,true,'Toronto','Brightloop','Full-time',null,35,0,now() - interval '2 days'),
('p6','lena','announce','Founders Fireside is open for RSVPs','Tech Square, December 1. Three founders, no slides, one long Q&A.','Alumni in Atlanta','alumni','ATL',false,null,null,null,'i1',58,0,now() - interval '3 days'),
('p7','nina','job','Mechatronics Co-op, Summer 2027 · Orbital Works','Denver. Bring something you built, even if it is held together with zip ties.','Students','students',null,true,'Denver','Orbital Works','Co-op',null,29,0,now() - interval '4 days'),
('p8','priya','job','Robotics Mentorship Cohort · Priya Raman','Six weeks, one project, a weekly call. Open to students who want to build before they graduate.','Students','students',null,true,'Seattle','Helio Robotics','Mentorship',null,44,0,now() - interval '5 days');
