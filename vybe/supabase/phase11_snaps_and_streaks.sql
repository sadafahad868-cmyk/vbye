-- VYBE Phase 11: private photo/video Snaps and mutual daily streaks.
-- Run after phase2.sql, phase3.sql, phase4_to_8.sql, phase9_grants_and_hardening.sql,
-- and phase10_stories_backend.sql.

create table if not exists public.snaps (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  media_type   text not null check (media_type in ('image', 'video')),
  media_path   text not null,
  thumb_path   text,
  filter       text not null default 'none'
    check (filter in ('none','vybe','warm','cool','noir','vintage','glow','fade','pop','dream','neon','sunset')),
  caption      text check (caption is null or char_length(caption) <= 100),
  duration_sec integer not null check (duration_sec between 1 and 15),
  expiry_mode  text not null check (expiry_mode in ('once', '24h')),
  created_at   timestamptz not null default now(),
  opened_at    timestamptz,
  expires_at   timestamptz not null default (now() + interval '24 hours'),
  constraint snaps_not_self check (sender_id <> recipient_id),
  constraint snaps_paths_owned check (
    (storage.foldername(media_path))[1] = sender_id::text
    and (thumb_path is null or (storage.foldername(thumb_path))[1] = sender_id::text)
  )
);
create index if not exists snaps_recipient_idx
  on public.snaps (recipient_id, sender_id, created_at desc);
create index if not exists snaps_sender_idx
  on public.snaps (sender_id, created_at desc);
create index if not exists snaps_expiry_idx
  on public.snaps (expires_at);

create table if not exists public.snap_streaks (
  user_low          uuid not null references public.profiles(id) on delete cascade,
  user_high         uuid not null references public.profiles(id) on delete cascade,
  current_streak    integer not null default 0 check (current_streak >= 0),
  best_streak       integer not null default 0 check (best_streak >= current_streak),
  last_completed_on date,
  updated_at        timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);

alter table public.snaps enable row level security;
alter table public.snap_streaks enable row level security;

drop policy if exists snaps_recipient_select on public.snaps;
create policy snaps_recipient_select on public.snaps for select to authenticated
  using (recipient_id = auth.uid());
drop policy if exists snaps_sender_delete on public.snaps;
create policy snaps_sender_delete on public.snaps for delete to authenticated
  using (sender_id = auth.uid() and opened_at is null);

-- Clients can observe only their received rows. All metadata queries and writes
-- go through the checked RPCs below.
grant select, delete on public.snaps to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('snaps', 'snaps', false, 26214400,
        array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists snaps_obj_insert on storage.objects;
create policy snaps_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'snaps' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists snaps_obj_select on storage.objects;
create policy snaps_obj_select on storage.objects for select to authenticated using (
  bucket_id = 'snaps' and exists (
    select 1 from public.snaps s
    where s.media_path = name and s.recipient_id = auth.uid() and s.expires_at > now()
  )
);

create or replace function public.send_snap(
  p_recipients uuid[],
  p_media_type text,
  p_media_path text,
  p_thumb_path text default null,
  p_filter text default 'none',
  p_caption text default null,
  p_duration_sec integer default 5,
  p_expiry text default 'once'
)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  recipient uuid;
  pair_low uuid;
  pair_high uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  sent_count integer := 0;
  next_streak integer;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if coalesce(cardinality(p_recipients), 0) not between 1 and 20
     or (select count(distinct x) from unnest(coalesce(p_recipients, '{}'::uuid[])) x)
        <> cardinality(p_recipients) then
    raise exception 'too_many';
  end if;
  if p_media_type not in ('image', 'video')
     or p_media_path is null
     or (storage.foldername(p_media_path))[1] <> me::text
     or (p_thumb_path is not null and (storage.foldername(p_thumb_path))[1] <> me::text)
     or p_expiry not in ('once', '24h')
     or p_filter not in ('none','vybe','warm','cool','noir','vintage','glow','fade','pop','dream','neon','sunset')
     or char_length(coalesce(p_caption, '')) > 100 then
    raise exception 'invalid_snap';
  end if;
  if (p_media_type = 'image' and p_duration_sec not in (3, 5, 8, 10))
     or (p_media_type = 'video' and p_duration_sec not between 1 and 15) then
    raise exception 'invalid_duration';
  end if;
  if exists (
    select 1 from unnest(p_recipients) x
    where x = me
       or not exists (
         select 1
         from public.follows a join public.follows b
           on b.follower_id = a.following_id and b.following_id = a.follower_id
         where a.follower_id = me and a.following_id = x
           and a.status = 'accepted' and b.status = 'accepted'
       )
       or public.is_blocked_pair(x)
  ) then
    raise exception 'not_friends';
  end if;

  foreach recipient in array p_recipients loop
    insert into public.snaps (
      sender_id, recipient_id, media_type, media_path, thumb_path,
      filter, caption, duration_sec, expiry_mode
    ) values (
      me, recipient, p_media_type, p_media_path, p_thumb_path,
      p_filter, nullif(trim(coalesce(p_caption, '')), ''), p_duration_sec, p_expiry
    );
    sent_count := sent_count + 1;

    -- Complete at most one streak day per friend pair, only after each friend
    -- has sent the other a Snap on the same calendar day in India.
    if exists (
      select 1 from public.snaps s
      where s.sender_id = recipient and s.recipient_id = me
        and (s.created_at at time zone 'Asia/Kolkata')::date = today
    ) then
      pair_low := least(me, recipient);
      pair_high := greatest(me, recipient);
      insert into public.snap_streaks (
        user_low, user_high, current_streak, best_streak, last_completed_on
      ) values (pair_low, pair_high, 1, 1, today)
      on conflict (user_low, user_high) do update set
        current_streak = case
          when public.snap_streaks.last_completed_on = today then public.snap_streaks.current_streak
          when public.snap_streaks.last_completed_on = today - 1 then public.snap_streaks.current_streak + 1
          else 1
        end,
        best_streak = greatest(
          public.snap_streaks.best_streak,
          case
            when public.snap_streaks.last_completed_on = today then public.snap_streaks.current_streak
            when public.snap_streaks.last_completed_on = today - 1 then public.snap_streaks.current_streak + 1
            else 1
          end
        ),
        last_completed_on = today,
        updated_at = now();
    end if;
  end loop;
  return sent_count;
end;
$$;

create or replace function public.snap_friends()
returns table (
  user_id uuid, username text, display_name text, avatar_url text,
  streak integer, best_streak integer, streak_at_risk boolean, streak_done_today boolean,
  you_sent_today boolean, they_sent_today boolean, unopened bigint, replayable bigint
)
language sql stable security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id, (now() at time zone 'Asia/Kolkata')::date as today)
  select p.id, p.username, p.display_name, p.avatar_url,
         case when coalesce(st.last_completed_on, date '0001-01-01') >= me.today - 1
              then coalesce(st.current_streak, 0) else 0 end,
         coalesce(st.best_streak, 0),
         coalesce(st.last_completed_on = me.today - 1, false),
         coalesce(st.last_completed_on = me.today, false),
         exists (
           select 1 from public.snaps s where s.sender_id = me.id and s.recipient_id = p.id
             and (s.created_at at time zone 'Asia/Kolkata')::date = me.today
         ),
         exists (
           select 1 from public.snaps s where s.sender_id = p.id and s.recipient_id = me.id
             and (s.created_at at time zone 'Asia/Kolkata')::date = me.today
         ),
         (select count(*) from public.snaps s
          where s.sender_id = p.id and s.recipient_id = me.id
            and s.opened_at is null and s.expires_at > now()),
         (select count(*) from public.snaps s
          where s.sender_id = p.id and s.recipient_id = me.id
            and s.expiry_mode = '24h' and s.opened_at is not null and s.expires_at > now())
  from me
  join public.follows a on a.follower_id = me.id and a.status = 'accepted'
  join public.profiles p on p.id = a.following_id
  join public.follows b on b.follower_id = p.id and b.following_id = me.id and b.status = 'accepted'
  left join public.snap_streaks st
    on st.user_low = least(me.id, p.id) and st.user_high = greatest(me.id, p.id)
  where not public.is_blocked_pair(p.id)
  order by coalesce(st.current_streak, 0) desc, p.username;
$$;

create or replace function public.snap_inbox()
returns table (
  id uuid, sender_id uuid, recipient_id uuid, media_type text, media_path text,
  filter text, caption text, duration_sec integer, expiry_mode text,
  created_at timestamptz, opened_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.sender_id, s.recipient_id, s.media_type, s.media_path,
         s.filter, s.caption, s.duration_sec, s.expiry_mode, s.created_at, s.opened_at
  from public.snaps s
  where s.recipient_id = auth.uid()
    and s.expires_at > now()
  order by s.created_at, s.id;
$$;

create or replace function public.snap_sent()
returns table (
  id uuid, username text, display_name text, avatar_url text,
  created_at timestamptz, opened_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, p.username, p.display_name, p.avatar_url, s.created_at, s.opened_at
  from public.snaps s
  join public.profiles p on p.id = s.recipient_id
  where s.sender_id = auth.uid()
  order by s.created_at desc
  limit 100;
$$;

create or replace function public.open_snap(p_snap uuid)
returns table (
  id uuid, media_path text, media_type text, filter text, caption text,
  duration_sec integer, expiry_mode text
)
language plpgsql security definer
set search_path = ''
as $$
declare
  s public.snaps;
begin
  if auth.uid() is null then raise exception 'not_found'; end if;
  select * into s from public.snaps as target
  where target.id = p_snap and target.recipient_id = auth.uid()
  for update;
  if not found then raise exception 'not_found'; end if;
  if s.expires_at <= now() then raise exception 'expired'; end if;
  if s.opened_at is not null and s.expiry_mode = 'once' then
    raise exception 'already_opened';
  end if;
  if s.opened_at is null then
    update public.snaps as target
      set opened_at = now(),
          expires_at = case when target.expiry_mode = 'once' then now() + interval '60 seconds' else target.expires_at end
      where target.id = p_snap
      returning target.* into s;
  end if;
  return query select s.id, s.media_path, s.media_type, s.filter, s.caption, s.duration_sec, s.expiry_mode;
end;
$$;

-- A view-once Snap is deleted only by its sender before the first open.
-- The RLS predicate above also prevents the recipient from changing any row.
revoke all on function public.send_snap(uuid[], text, text, text, text, text, integer, text) from public, anon;
revoke all on function public.snap_friends() from public, anon;
revoke all on function public.snap_inbox() from public, anon;
revoke all on function public.snap_sent() from public, anon;
revoke all on function public.open_snap(uuid) from public, anon;
grant execute on function public.send_snap(uuid[], text, text, text, text, text, integer, text),
  public.snap_friends(), public.snap_inbox(), public.snap_sent(), public.open_snap(uuid)
  to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.snaps;
    exception when duplicate_object then
      null;
    end;
  end if;
end
$$;
