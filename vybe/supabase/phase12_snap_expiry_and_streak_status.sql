-- VYBE phase 12: Snap expiry choice (View Once / 24 Hours) + "who sent today" streak status.
-- ALREADY APPLIED to the live Supabase project as migration "vybe_snap_expiry_modes_and_streak_status".
-- Run it ONLY on a fresh project, after phase 2 -> phase 11. Do not re-run it on the live database.
--
-- 'once' : one view, readable for duration+60s after opening.
-- '24h'  : the recipient can re-open it any number of times until 24 hours after it was sent.

alter table public.snaps add column if not exists expiry_mode text not null default 'once';
alter table public.snaps drop constraint if exists snaps_expiry_mode_check;
alter table public.snaps add constraint snaps_expiry_mode_check check (expiry_mode in ('once','24h'));

------------------------------------------------------------ send_snap (+ p_expiry)
drop function if exists public.send_snap(uuid[], text, text, text, text, text, int);
create function public.send_snap(
  p_recipients uuid[], p_media_type text, p_media_path text, p_thumb_path text default null,
  p_filter text default 'none', p_caption text default null, p_duration_sec int default 5, p_expiry text default 'once')
returns int language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); uniq uuid[] := array(select distinct unnest(coalesce(p_recipients, '{}'))); rid uuid; n int := 0;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if p_expiry not in ('once','24h') then raise exception 'invalid_expiry'; end if;
  if cardinality(uniq) not between 1 and 20 then raise exception 'too_many'; end if;
  foreach rid in array uniq loop
    if not public.can_snap(rid) then raise exception 'not_friends'; end if;
  end loop;
  foreach rid in array uniq loop
    insert into public.snaps (sender_id, recipient_id, media_type, media_path, thumb_path, filter, caption, duration_sec, expiry_mode, expires_at)
    values (me, rid, p_media_type, p_media_path, p_thumb_path, p_filter, nullif(trim(p_caption), ''), p_duration_sec, p_expiry,
            case when p_expiry = '24h' then now() + interval '24 hours' else now() + interval '30 days' end);
    perform public.bump_streak(me, rid);
    perform public.notify(rid, me, 'snap', me);
    n := n + 1;
  end loop;
  return n;
end $$;

------------------------------------------------------------ open_snap
drop function if exists public.open_snap(uuid);
create function public.open_snap(p_snap uuid)
returns table (id uuid, sender_id uuid, media_type text, media_path text, filter text, caption text, duration_sec int,
               opened_at timestamptz, expiry_mode text)
language plpgsql security definer set search_path = public as $$
declare s public.snaps;
begin
  select * into s from public.snaps sn where sn.id = p_snap and sn.recipient_id = auth.uid() for update;
  if s.id is null then raise exception 'not_found'; end if;
  if s.expires_at <= now() then raise exception 'expired'; end if;
  if s.expiry_mode = 'once' and s.opened_at is not null
     and now() > s.opened_at + make_interval(secs => s.duration_sec + 60) then
    raise exception 'already_opened';
  end if;
  if s.opened_at is null then
    update public.snaps sn set opened_at = now() where sn.id = s.id;
    s.opened_at := now();
  end if;
  return query select s.id, s.sender_id, s.media_type, s.media_path, s.filter, s.caption, s.duration_sec, s.opened_at, s.expiry_mode;
end $$;

------------------------------------------------------------ inbox (new + still-replayable 24h snaps)
drop function if exists public.snap_inbox();
create function public.snap_inbox()
returns table (id uuid, sender_id uuid, username text, display_name text, avatar_url text, media_type text, filter text,
               caption text, duration_sec int, created_at timestamptz, expiry_mode text, opened_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select s.id, s.sender_id, pr.username, pr.display_name, pr.avatar_url, s.media_type, s.filter, s.caption, s.duration_sec,
         s.created_at, s.expiry_mode, s.opened_at
  from public.snaps s join public.profiles pr on pr.id = s.sender_id
  where s.recipient_id = auth.uid() and s.expires_at > now() and (s.opened_at is null or s.expiry_mode = '24h')
  order by s.created_at asc limit 100;
$$;

------------------------------------------------------------ friends list (+ you/they sent today, replayable)
drop function if exists public.snap_friends();
create function public.snap_friends()
returns table (user_id uuid, username text, display_name text, avatar_url text, streak int, streak_at_risk boolean,
               streak_done_today boolean, you_sent_today boolean, they_sent_today boolean, best_streak int,
               unopened int, replayable int, last_snap_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select pr.id as user_id, pr.username, pr.display_name, pr.avatar_url,
         case when st.last_extended_day is not null and t.d <= st.last_extended_day + 1 then st.count else 0 end as streak,
         coalesce(st.count > 0 and t.d = st.last_extended_day + 1, false) as streak_at_risk,
         coalesce(st.last_extended_day = t.d, false) as streak_done_today,
         coalesce((case when auth.uid() = st.user_low then st.low_day else st.high_day end) = t.d, false) as you_sent_today,
         coalesce((case when auth.uid() = st.user_low then st.high_day else st.low_day end) = t.d, false) as they_sent_today,
         coalesce(st.best, 0) as best_streak,
         (select count(*)::int from public.snaps s where s.sender_id = pr.id and s.recipient_id = auth.uid()
             and s.opened_at is null and s.expires_at > now()) as unopened,
         (select count(*)::int from public.snaps s where s.sender_id = pr.id and s.recipient_id = auth.uid()
             and s.opened_at is not null and s.expiry_mode = '24h' and s.expires_at > now()) as replayable,
         (select max(s.created_at) from public.snaps s
           where (s.sender_id = pr.id and s.recipient_id = auth.uid()) or (s.sender_id = auth.uid() and s.recipient_id = pr.id)) as last_snap_at
  from public.profiles pr
  cross join (select (now() at time zone public.snap_tz())::date as d) t
  left join public.snap_streaks st on st.user_low = least(pr.id, auth.uid()) and st.user_high = greatest(pr.id, auth.uid())
  where auth.uid() is not null and pr.id <> auth.uid()
    and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = pr.id and f.status = 'accepted')
    and exists (select 1 from public.follows f where f.follower_id = pr.id and f.following_id = auth.uid() and f.status = 'accepted')
    and not public.is_blocked_pair(pr.id)
  order by unopened desc, streak desc, last_snap_at desc nulls last
  limit 100;
$$;

grant execute on function public.send_snap(uuid[],text,text,text,text,text,int,text), public.open_snap(uuid),
  public.snap_inbox(), public.snap_friends() to authenticated;
revoke execute on function public.send_snap(uuid[],text,text,text,text,text,int,text), public.open_snap(uuid),
  public.snap_inbox(), public.snap_friends() from public, anon;

------------------------------------------------------------ storage: readable after opening, per mode
drop policy if exists snaps_obj_select on storage.objects;
create policy snaps_obj_select on storage.objects for select to authenticated using (
  bucket_id = 'snaps' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.snaps s
                where (s.media_path = name or s.thumb_path = name) and s.recipient_id = auth.uid()
                  and s.opened_at is not null
                  and ((s.expiry_mode = 'once' and now() < s.opened_at + make_interval(secs => s.duration_sec + 60))
                    or (s.expiry_mode = '24h'  and now() < s.expires_at)))));
