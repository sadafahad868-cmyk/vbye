-- VYBE Phase 3: follows, posts, likes, comments, saves, blocks, reports
-- Run this whole file once in Supabase > SQL Editor (after phase2.sql).

------------------------------------------------------------------ TABLES
create table if not exists public.blocked_users (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- One row per follow. Private accounts get status 'pending' until approved.
create table if not exists public.follows (
  follower_id  uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  status       text not null default 'accepted' check (status in ('pending','accepted')),
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),          -- blocks duplicate requests
  check (follower_id <> following_id)
);
create index if not exists follows_following_idx on public.follows (following_id, status);
create index if not exists follows_follower_idx  on public.follows (follower_id, status);

create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  body       text check (body is null or char_length(body) between 1 and 500),
  image_path text,
  created_at timestamptz not null default now(),
  check (body is not null or image_path is not null),
  check (image_path is null or (storage.foldername(image_path))[1] = author_id::text)
);
create index if not exists posts_author_idx  on public.posts (author_id, created_at desc);
create index if not exists posts_created_idx on public.posts (created_at desc);

create table if not exists public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_likes_user_idx on public.post_likes (user_id);

create table if not exists public.post_saves (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at desc);

create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('user','post','comment')),
  target_id   uuid not null,
  reason      text not null check (reason in ('spam','harassment','inappropriate','impersonation','self_harm','other')),
  details     text check (details is null or char_length(details) <= 500),
  status      text not null default 'open' check (status in ('open','reviewed','actioned','dismissed')),
  created_at  timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)       -- no duplicate reports
);
create index if not exists reports_status_idx on public.reports (status, created_at);

------------------------------------------------------------------ HELPER FUNCTIONS
-- The other person blocked me (used to hide their profile from me).
create or replace function public.blocked_me(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.blocked_users where blocker_id = other and blocked_id = auth.uid());
$$;

-- A block exists in either direction (used to hide content both ways).
create or replace function public.is_blocked_pair(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.blocked_users
    where (blocker_id = auth.uid() and blocked_id = other)
       or (blocker_id = other and blocked_id = auth.uid()));
$$;

create or replace function public.is_following(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.follows
    where follower_id = auth.uid() and following_id = target and status = 'accepted');
$$;

-- Can the current user see this person's posts and lists?
create or replace function public.can_view_content(owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select owner = auth.uid()
      or (not public.is_blocked_pair(owner)
          and ((select not is_private from public.profiles where id = owner)
               or public.is_following(owner)));
$$;

------------------------------------------------------------------ ABUSE LIMITS
create or replace function public.limit_rate()
returns trigger language plpgsql security definer set search_path = public as $$
declare lim int := tg_argv[0]::int; win interval := tg_argv[1]::interval; col text := tg_argv[2]; n int;
begin
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - $2',
                 tg_table_schema, tg_table_name, col)
    into n using (to_jsonb(new) ->> col)::uuid, win;
  if n >= lim then raise exception 'rate_limit'; end if;
  return new;
end $$;

drop trigger if exists posts_rate on public.posts;
create trigger posts_rate before insert on public.posts
  for each row execute function public.limit_rate(30, '1 hour', 'author_id');
drop trigger if exists comments_rate on public.comments;
create trigger comments_rate before insert on public.comments
  for each row execute function public.limit_rate(60, '1 hour', 'author_id');
drop trigger if exists follows_rate on public.follows;
create trigger follows_rate before insert on public.follows
  for each row execute function public.limit_rate(200, '1 hour', 'follower_id');
drop trigger if exists reports_rate on public.reports;
create trigger reports_rate before insert on public.reports
  for each row execute function public.limit_rate(20, '1 day', 'reporter_id');

-- Status is decided by the database, never by the client.
create or replace function public.follows_force_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.status := case when (select is_private from public.profiles where id = new.following_id)
                     then 'pending' else 'accepted' end;
  return new;
end $$;
drop trigger if exists follows_status on public.follows;
create trigger follows_status before insert on public.follows
  for each row execute function public.follows_force_status();

------------------------------------------------------------------ RLS
alter table public.blocked_users enable row level security;
alter table public.follows       enable row level security;
alter table public.posts         enable row level security;
alter table public.post_likes    enable row level security;
alter table public.post_saves    enable row level security;
alter table public.comments      enable row level security;
alter table public.reports       enable row level security;

-- Profiles: everyone signed in can open a profile page (so they can request to follow
-- a private account). Posts and lists of private accounts stay protected below.
-- Anonymous visitors see public profiles only. Someone who blocked you is hidden from you.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (
  id = auth.uid()
  or (not public.blocked_me(id) and (is_private = false or auth.uid() is not null)));

-- Makes this file safe to run again: remove old versions of these policies first.
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('blocked_users','follows','posts','post_likes','post_saves','comments','reports')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

-- blocked_users: you manage only your own blocks (inserting goes through block_user()).
create policy blocks_select on public.blocked_users for select using (blocker_id = auth.uid());
create policy blocks_delete on public.blocked_users for delete using (blocker_id = auth.uid());

-- follows
create policy follows_select on public.follows for select
  using (follower_id = auth.uid() or following_id = auth.uid());
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and not public.is_blocked_pair(following_id));
create policy follows_accept on public.follows for update to authenticated
  using (following_id = auth.uid()) with check (following_id = auth.uid() and status = 'accepted');
create policy follows_delete on public.follows for delete to authenticated
  using (follower_id = auth.uid() or following_id = auth.uid());   -- unfollow, reject, remove follower
revoke update on public.follows from authenticated, anon;
grant update (status) on public.follows to authenticated;

-- posts
create policy posts_select on public.posts for select using (public.can_view_content(author_id));
create policy posts_insert on public.posts for insert to authenticated with check (author_id = auth.uid());
create policy posts_delete on public.posts for delete to authenticated using (author_id = auth.uid());

-- likes and saves
create policy likes_select on public.post_likes for select
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy likes_insert on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));
create policy likes_delete on public.post_likes for delete to authenticated using (user_id = auth.uid());

create policy saves_select on public.post_saves for select to authenticated using (user_id = auth.uid());
create policy saves_insert on public.post_saves for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));
create policy saves_delete on public.post_saves for delete to authenticated using (user_id = auth.uid());

-- comments (the post owner can also remove comments on their post)
create policy comments_select on public.comments for select
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = auth.uid()
         or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

-- reports: you can file and see only your own. Moderators review in the dashboard (service role).
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy reports_select on public.reports for select to authenticated using (reporter_id = auth.uid());

------------------------------------------------------------------ RPCs
-- One round trip per feed page: posts + author + counts + my like/save.
create or replace function public.get_posts(
  p_mode text, p_author uuid default null, p_post uuid default null,
  p_before timestamptz default null, p_limit int default 10)
returns table (id uuid, author_id uuid, body text, image_path text, created_at timestamptz,
               username text, display_name text, avatar_url text,
               like_count bigint, comment_count bigint, liked boolean, saved boolean)
language sql stable security invoker set search_path = public as $$
  select p.id, p.author_id, p.body, p.image_path, p.created_at,
         pr.username, pr.display_name, pr.avatar_url,
         (select count(*) from public.post_likes l where l.post_id = p.id),
         (select count(*) from public.comments c where c.post_id = p.id),
         exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()),
         exists (select 1 from public.post_saves s where s.post_id = p.id and s.user_id = auth.uid())
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  where (p_before is null or p.created_at < p_before)
    and case p_mode
          when 'feed'   then p.author_id = auth.uid()
                             or p.author_id in (select f.following_id from public.follows f
                                                where f.follower_id = auth.uid() and f.status = 'accepted')
          when 'user'   then p.author_id = p_author
          when 'single' then p.id = p_post
          when 'saved'  then exists (select 1 from public.post_saves s
                                     where s.post_id = p.id and s.user_id = auth.uid())
          else false end
  order by p.created_at desc
  limit least(greatest(p_limit, 1), 30);
$$;
grant execute on function public.get_posts(text, uuid, uuid, timestamptz, int) to anon, authenticated;

create or replace function public.profile_stats(p_user uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); can boolean := public.can_view_content(p_user);
begin
  return json_build_object(
    'followers', (select count(*) from public.follows where following_id = p_user and status = 'accepted'),
    'following', (select count(*) from public.follows where follower_id = p_user and status = 'accepted'),
    'posts', case when can then (select count(*) from public.posts where author_id = p_user) else null end,
    'can_view', can,
    'follow_status', coalesce((select status from public.follows where follower_id = me and following_id = p_user), 'none'),
    'follows_me', exists (select 1 from public.follows where follower_id = p_user and following_id = me and status = 'accepted'),
    'blocked_by_me', exists (select 1 from public.blocked_users where blocker_id = me and blocked_id = p_user));
end $$;
grant execute on function public.profile_stats(uuid) to anon, authenticated;

create or replace function public.follow_list(p_user uuid, p_kind text, p_limit int default 30, p_offset int default 0)
returns table (id uuid, username text, display_name text, avatar_url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_content(p_user) then return; end if;
  if p_kind = 'followers' then
    return query
      select pr.id, pr.username, pr.display_name, pr.avatar_url
      from public.follows f join public.profiles pr on pr.id = f.follower_id
      where f.following_id = p_user and f.status = 'accepted' and not public.is_blocked_pair(pr.id)
      order by f.created_at desc limit least(p_limit, 50) offset p_offset;
  else
    return query
      select pr.id, pr.username, pr.display_name, pr.avatar_url
      from public.follows f join public.profiles pr on pr.id = f.following_id
      where f.follower_id = p_user and f.status = 'accepted' and not public.is_blocked_pair(pr.id)
      order by f.created_at desc limit least(p_limit, 50) offset p_offset;
  end if;
end $$;
grant execute on function public.follow_list(uuid, text, int, int) to anon, authenticated;

create or replace function public.block_user(p_target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_target = auth.uid() then raise exception 'invalid'; end if;
  insert into public.blocked_users (blocker_id, blocked_id) values (auth.uid(), p_target)
    on conflict do nothing;
  delete from public.follows
   where (follower_id = auth.uid() and following_id = p_target)
      or (follower_id = p_target and following_id = auth.uid());
end $$;
revoke all on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

------------------------------------------------------------------ POST IMAGES (private bucket, signed URLs)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types, public = false;

drop policy if exists post_images_select on storage.objects;
create policy post_images_select on storage.objects for select using (
  bucket_id = 'post-images' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.posts p where p.image_path = name and public.can_view_content(p.author_id))));
drop policy if exists post_images_insert on storage.objects;
create policy post_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists post_images_delete on storage.objects;
create policy post_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text);
