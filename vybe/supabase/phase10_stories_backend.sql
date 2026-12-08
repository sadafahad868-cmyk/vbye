-- VYBE Phase 10: Stories, close-friends privacy, views, and highlights.
-- Run after phase2.sql, phase3.sql, phase4_to_8.sql, and phase9_grants_and_hardening.sql.

create table if not exists public.stories (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles(id) on delete cascade,
  media_type  text not null check (media_type in ('image', 'video', 'text')),
  media_path  text,
  thumb_path  text,
  text_body   text,
  background  text,
  overlays    jsonb not null default '[]'::jsonb check (jsonb_typeof(overlays) = 'array'),
  audience    text not null default 'everyone' check (audience in ('everyone', 'close_friends')),
  duration_ms integer not null default 5000 check (duration_ms between 1000 and 60000),
  music       jsonb,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '24 hours'),
  constraint stories_media_shape check (
    (media_type in ('image', 'video') and media_path is not null and text_body is null)
    or (media_type = 'text' and media_path is null and text_body is not null
        and char_length(text_body) between 1 and 300)
  ),
  constraint stories_paths_owned check (
    (media_path is null or (storage.foldername(media_path))[1] = author_id::text)
    and (thumb_path is null or (storage.foldername(thumb_path))[1] = author_id::text)
  )
);
create index if not exists stories_author_active_idx
  on public.stories (author_id, created_at desc);
create index if not exists stories_expiry_idx
  on public.stories (expires_at);

create table if not exists public.story_mentions (
  story_id     uuid not null references public.stories(id) on delete cascade,
  mentioned_id uuid not null references public.profiles(id) on delete cascade,
  primary key (story_id, mentioned_id)
);

create table if not exists public.story_views (
  story_id  uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index if not exists story_views_viewer_idx
  on public.story_views (viewer_id, story_id);

create table if not exists public.story_reactions (
  story_id  uuid not null references public.stories(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  emoji     text not null check (emoji in ('❤️', '🔥', '😂', '😮', '😢', '👏')),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create table if not exists public.close_friends (
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);

create table if not exists public.story_hidden_from (
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  hidden_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, hidden_id),
  check (owner_id <> hidden_id)
);

create table if not exists public.story_highlights (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  title      text not null check (char_length(trim(title)) between 1 and 24),
  cover_path text,
  created_at timestamptz not null default now(),
  check (cover_path is null or (storage.foldername(cover_path))[1] = owner_id::text)
);
create index if not exists story_highlights_owner_idx
  on public.story_highlights (owner_id, created_at desc);

create table if not exists public.story_highlight_items (
  highlight_id uuid not null references public.story_highlights(id) on delete cascade,
  story_id     uuid not null references public.stories(id) on delete cascade,
  position     integer not null default 0 check (position >= 0),
  created_at   timestamptz not null default now(),
  primary key (highlight_id, story_id)
);
create index if not exists story_highlight_items_order_idx
  on public.story_highlight_items (highlight_id, position, created_at);

alter table public.stories enable row level security;
alter table public.story_mentions enable row level security;
alter table public.story_views enable row level security;
alter table public.story_reactions enable row level security;
alter table public.close_friends enable row level security;
alter table public.story_hidden_from enable row level security;
alter table public.story_highlights enable row level security;
alter table public.story_highlight_items enable row level security;

-- A viewer must be signed in, allowed to see the author's profile, not hidden
-- by that author, and included in the close-friends list when required.
create or replace function public.story_visible_to(p_story uuid, p_viewer uuid, p_allow_expired boolean default false)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_viewer is not null
     and p_viewer = auth.uid()
     and exists (
       select 1
       from public.stories s
       where s.id = p_story
         and (p_allow_expired or s.expires_at > now())
         and (
           s.author_id = p_viewer
           or (
             public.can_view_content(s.author_id)
             and not exists (
               select 1 from public.story_hidden_from h
               where h.owner_id = s.author_id and h.hidden_id = p_viewer
             )
             and (
               s.audience = 'everyone'
               or exists (
                 select 1 from public.close_friends f
                 where f.owner_id = s.author_id and f.friend_id = p_viewer
               )
             )
           )
         )
     );
$$;
revoke all on function public.story_visible_to(uuid, uuid, boolean) from public, anon;
grant execute on function public.story_visible_to(uuid, uuid, boolean) to authenticated;

drop policy if exists stories_select on public.stories;
create policy stories_select on public.stories for select to authenticated
  using (public.story_visible_to(id, auth.uid(), false));
drop policy if exists stories_delete on public.stories;
create policy stories_delete on public.stories for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists close_friends_select on public.close_friends;
create policy close_friends_select on public.close_friends for select to authenticated
  using (owner_id = auth.uid());
drop policy if exists close_friends_insert on public.close_friends;
create policy close_friends_insert on public.close_friends for insert to authenticated
  with check (owner_id = auth.uid() and not public.is_blocked_pair(friend_id));
drop policy if exists close_friends_delete on public.close_friends;
create policy close_friends_delete on public.close_friends for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists story_hidden_select on public.story_hidden_from;
create policy story_hidden_select on public.story_hidden_from for select to authenticated
  using (owner_id = auth.uid());
drop policy if exists story_hidden_insert on public.story_hidden_from;
create policy story_hidden_insert on public.story_hidden_from for insert to authenticated
  with check (owner_id = auth.uid() and not public.is_blocked_pair(hidden_id));
drop policy if exists story_hidden_delete on public.story_hidden_from;
create policy story_hidden_delete on public.story_hidden_from for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists story_highlights_select on public.story_highlights;
create policy story_highlights_select on public.story_highlights for select to authenticated
  using (owner_id = auth.uid() or public.can_view_content(owner_id));
drop policy if exists story_highlights_insert on public.story_highlights;
create policy story_highlights_insert on public.story_highlights for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists story_highlights_update on public.story_highlights;
create policy story_highlights_update on public.story_highlights for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists story_highlights_delete on public.story_highlights;
create policy story_highlights_delete on public.story_highlights for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists story_highlight_items_select on public.story_highlight_items;
create policy story_highlight_items_select on public.story_highlight_items for select to authenticated
  using (exists (
    select 1 from public.story_highlights h join public.stories s
      on s.id = story_id
    where h.id = highlight_id
      and (h.owner_id = auth.uid() or public.can_view_content(h.owner_id))
      and public.story_visible_to(s.id, auth.uid(), true)
  ));
drop policy if exists story_highlight_items_insert on public.story_highlight_items;
create policy story_highlight_items_insert on public.story_highlight_items for insert to authenticated
  with check (exists (
    select 1 from public.story_highlights h join public.stories s on s.id = story_id
    where h.id = highlight_id and h.owner_id = auth.uid() and s.author_id = auth.uid()
  ));
drop policy if exists story_highlight_items_update on public.story_highlight_items;
create policy story_highlight_items_update on public.story_highlight_items for update to authenticated
  using (exists (
    select 1 from public.story_highlights h where h.id = highlight_id and h.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.story_highlights h where h.id = highlight_id and h.owner_id = auth.uid()
  ));
drop policy if exists story_highlight_items_delete on public.story_highlight_items;
create policy story_highlight_items_delete on public.story_highlight_items for delete to authenticated
  using (exists (
    select 1 from public.story_highlights h where h.id = highlight_id and h.owner_id = auth.uid()
  ));

grant select, delete on public.stories to authenticated;
grant select, insert, update, delete on public.story_highlights to authenticated;
grant select, insert, update, delete on public.story_highlight_items to authenticated;
grant select, insert, delete on public.close_friends to authenticated;
grant select, insert, delete on public.story_hidden_from to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stories', 'stories', false, 52428800,
        array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists stories_obj_select on storage.objects;
create policy stories_obj_select on storage.objects for select to authenticated using (
  bucket_id = 'stories' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select 1 from public.stories s
      where (s.media_path = name or s.thumb_path = name)
        and (
          public.story_visible_to(s.id, auth.uid(), false)
          or (
            exists (
              select 1 from public.story_highlight_items i
              join public.story_highlights h on h.id = i.highlight_id
              where i.story_id = s.id and public.can_view_content(h.owner_id)
            )
            and public.story_visible_to(s.id, auth.uid(), true)
          )
        )
    )
  )
);
drop policy if exists stories_obj_insert on storage.objects;
create policy stories_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists stories_obj_delete on storage.objects;
create policy stories_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.create_story(
  p_media_type text,
  p_media_path text default null,
  p_thumb_path text default null,
  p_text text default null,
  p_background text default null,
  p_overlays jsonb default '[]'::jsonb,
  p_audience text default 'everyone',
  p_duration_ms integer default 5000,
  p_music jsonb default null,
  p_mentions uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sid uuid;
  item jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_media_type not in ('image', 'video', 'text') then raise exception 'invalid_story'; end if;
  if p_audience not in ('everyone', 'close_friends') then raise exception 'invalid_audience'; end if;
  if p_duration_ms not between 1000 and 60000 then raise exception 'invalid_duration'; end if;
  if p_media_type in ('image', 'video') then
    if p_media_path is null or (storage.foldername(p_media_path))[1] <> me::text or p_text is not null then
      raise exception 'invalid_story';
    end if;
  elsif p_media_path is not null or char_length(trim(coalesce(p_text, ''))) not between 1 and 300 then
    raise exception 'invalid_story';
  end if;
  if p_thumb_path is not null and (storage.foldername(p_thumb_path))[1] <> me::text then
    raise exception 'invalid_story';
  end if;
  if p_media_type = 'text'
     and coalesce(p_background, '') !~ '^#[0-9A-Fa-f]{6}(,#[0-9A-Fa-f]{6})?$' then
    raise exception 'invalid_background';
  end if;
  if jsonb_typeof(coalesce(p_overlays, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_overlays, '[]'::jsonb)) > 20
     or octet_length(coalesce(p_overlays, '[]'::jsonb)::text) > 8000 then
    raise exception 'invalid_overlays';
  end if;
  for item in select value from jsonb_array_elements(coalesce(p_overlays, '[]'::jsonb))
  loop
    if coalesce(item->>'type', '') not in ('text', 'emoji')
       or coalesce(item->>'x', '') !~ '^-?[0-9]+([.][0-9]+)?$'
       or coalesce(item->>'y', '') !~ '^-?[0-9]+([.][0-9]+)?$'
       or (item->>'x')::numeric not between 0 and 1
       or (item->>'y')::numeric not between 0 and 1
       or (item->>'rot' is not null and (item->>'rot') !~ '^-?[0-9]+([.][0-9]+)?$')
       or (item->>'rot' is not null and (item->>'rot')::numeric not between -360 and 360)
       or (item->>'scale' is not null and (item->>'scale') !~ '^[0-9]+([.][0-9]+)?$')
       or (item->>'scale' is not null and (item->>'scale')::numeric not between 0.2 and 4)
       or (item->>'color' is not null and (item->>'color') !~ '^#[0-9A-Fa-f]{6}$')
       or (item->>'type' = 'text' and char_length(coalesce(item->>'t', '')) = 0)
       or (item->>'type' = 'emoji' and char_length(coalesce(item->>'e', '')) = 0)
       or char_length(coalesce(item->>'t', item->>'e', '')) > 80 then
      raise exception 'invalid_overlays';
    end if;
  end loop;
  if p_music is not null and
     (jsonb_typeof(p_music) <> 'object' or octet_length(p_music::text) > 1500
      or (p_music->>'sticker_style' is not null
          and p_music->>'sticker_style' not in ('compact', 'record', 'pill'))) then
    raise exception 'invalid_music';
  end if;
  if coalesce(cardinality(p_mentions), 0) > 5
     or (select count(distinct x) from unnest(coalesce(p_mentions, '{}'::uuid[])) x)
        <> coalesce(cardinality(p_mentions), 0)
     or exists (
       select 1 from unnest(coalesce(p_mentions, '{}'::uuid[])) x
       where x = me or not exists (select 1 from public.profiles p where p.id = x)
     ) then
    raise exception 'invalid_mentions';
  end if;
  if p_audience = 'close_friends' and not exists (
    select 1 from public.close_friends f where f.owner_id = me
  ) then
    raise exception 'no_close_friends';
  end if;

  insert into public.stories (
    author_id, media_type, media_path, thumb_path, text_body, background,
    overlays, audience, duration_ms, music
  ) values (
    me, p_media_type, p_media_path, p_thumb_path,
    case when p_media_type = 'text' then trim(p_text) else null end,
    p_background, coalesce(p_overlays, '[]'::jsonb), p_audience,
    p_duration_ms, p_music
  ) returning id into sid;

  insert into public.story_mentions (story_id, mentioned_id)
    select sid, x from unnest(coalesce(p_mentions, '{}'::uuid[])) x;
  return sid;
end;
$$;

create or replace function public.story_tray()
returns table (
  author_id uuid, is_me boolean, username text, display_name text, avatar_url text,
  close_friends boolean, has_unseen boolean
)
language sql stable security definer
set search_path = ''
as $$
  select s.author_id, s.author_id = auth.uid(), p.username, p.display_name, p.avatar_url,
         bool_or(s.audience = 'close_friends'),
         bool_or(not exists (
           select 1 from public.story_views v
           where v.story_id = s.id and v.viewer_id = auth.uid()
         ))
  from public.stories s
  join public.profiles p on p.id = s.author_id
  where auth.uid() is not null
    and s.expires_at > now()
    and public.story_visible_to(s.id, auth.uid(), false)
  group by s.author_id, p.username, p.display_name, p.avatar_url
  order by (s.author_id = auth.uid()) desc, max(s.created_at) desc;
$$;

create or replace function public.get_user_stories(p_user uuid)
returns table (
  id uuid, author_id uuid, media_type text, media_path text, thumb_path text,
  text_body text, background text, overlays jsonb, audience text, duration_ms integer,
  music jsonb, created_at timestamptz, expires_at timestamptz, viewed boolean,
  my_reaction text, view_count bigint, mentions jsonb
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.author_id, s.media_type, s.media_path, s.thumb_path, s.text_body,
         s.background, s.overlays, s.audience, s.duration_ms, s.music, s.created_at,
         s.expires_at,
         exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid()),
         (select r.emoji from public.story_reactions r where r.story_id = s.id and r.user_id = auth.uid()),
         (select count(*) from public.story_views v where v.story_id = s.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username))
           from public.story_mentions m join public.profiles p on p.id = m.mentioned_id
           where m.story_id = s.id
         ), '[]'::jsonb)
  from public.stories s
  where s.author_id = p_user
    and public.story_visible_to(s.id, auth.uid(), false)
  order by s.created_at;
$$;

create or replace function public.get_story_archive(p_before timestamptz default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, media_type text, media_path text, thumb_path text,
  text_body text, background text, overlays jsonb, audience text, duration_ms integer,
  music jsonb, created_at timestamptz, expires_at timestamptz, viewed boolean,
  my_reaction text, view_count bigint, mentions jsonb
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.author_id, s.media_type, s.media_path, s.thumb_path, s.text_body,
         s.background, s.overlays, s.audience, s.duration_ms, s.music, s.created_at,
         s.expires_at,
         exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid()),
         (select r.emoji from public.story_reactions r where r.story_id = s.id and r.user_id = auth.uid()),
         (select count(*) from public.story_views v where v.story_id = s.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username))
           from public.story_mentions m join public.profiles p on p.id = m.mentioned_id
           where m.story_id = s.id
         ), '[]'::jsonb)
  from public.stories s
  where auth.uid() is not null and s.author_id = auth.uid()
    and s.expires_at <= now()
    and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

create or replace function public.get_highlights(p_user uuid)
returns table (
  id uuid, title text, cover_path text, fallback_path text, item_count bigint
)
language sql stable security definer
set search_path = ''
as $$
  select h.id, h.title, h.cover_path,
         (select s.media_path from public.story_highlight_items i
          join public.stories s on s.id = i.story_id
          where i.highlight_id = h.id order by i.position, i.created_at limit 1),
         (select count(*) from public.story_highlight_items i where i.highlight_id = h.id)
  from public.story_highlights h
  where h.owner_id = p_user
    and (h.owner_id = auth.uid() or public.can_view_content(h.owner_id))
  order by h.created_at;
$$;

create or replace function public.get_highlight_stories(p_highlight uuid)
returns table (
  id uuid, author_id uuid, media_type text, media_path text, thumb_path text,
  text_body text, background text, overlays jsonb, audience text, duration_ms integer,
  music jsonb, created_at timestamptz, expires_at timestamptz, viewed boolean,
  my_reaction text, view_count bigint, mentions jsonb
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.author_id, s.media_type, s.media_path, s.thumb_path, s.text_body,
         s.background, s.overlays, s.audience, s.duration_ms, s.music, s.created_at,
         s.expires_at,
         exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid()),
         (select r.emoji from public.story_reactions r where r.story_id = s.id and r.user_id = auth.uid()),
         (select count(*) from public.story_views v where v.story_id = s.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username))
           from public.story_mentions m join public.profiles p on p.id = m.mentioned_id
           where m.story_id = s.id
         ), '[]'::jsonb)
  from public.story_highlights h
  join public.story_highlight_items i on i.highlight_id = h.id
  join public.stories s on s.id = i.story_id
  where h.id = p_highlight
    and public.can_view_content(h.owner_id)
    and public.story_visible_to(s.id, auth.uid(), true)
  order by i.position, i.created_at;
$$;

create or replace function public.mark_story_viewed(p_story uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.story_visible_to(p_story, auth.uid(), false) then
    raise exception 'not_allowed';
  end if;
  insert into public.story_views (story_id, viewer_id)
  select p_story, auth.uid()
  where exists (select 1 from public.stories s where s.id = p_story and s.author_id <> auth.uid())
  on conflict (story_id, viewer_id) do nothing;
end;
$$;

create or replace function public.story_viewers(p_story uuid)
returns table (user_id uuid, username text, display_name text, avatar_url text, emoji text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.stories s where s.id = p_story and s.author_id = auth.uid()
  ) then
    raise exception 'not_allowed';
  end if;
  return query
    select v.viewer_id, p.username, p.display_name, p.avatar_url, r.emoji
    from public.story_views v
    join public.profiles p on p.id = v.viewer_id
    left join public.story_reactions r on r.story_id = v.story_id and r.user_id = v.viewer_id
    where v.story_id = p_story
    order by v.viewed_at desc;
end;
$$;

create or replace function public.react_to_story(p_story uuid, p_emoji text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_emoji not in ('❤️', '🔥', '😂', '😮', '😢', '👏')
     or not public.story_visible_to(p_story, auth.uid(), false) then
    raise exception 'not_allowed';
  end if;
  if exists (select 1 from public.stories s where s.id = p_story and s.author_id = auth.uid()) then
    raise exception 'not_allowed';
  end if;
  insert into public.story_reactions (story_id, user_id, emoji)
  values (p_story, auth.uid(), p_emoji)
  on conflict (story_id, user_id) do update set emoji = excluded.emoji, created_at = now();
end;
$$;

create or replace function public.reply_to_story(p_story uuid, p_body text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  owner_id uuid;
  conversation_id uuid;
begin
  if me is null or char_length(trim(coalesce(p_body, ''))) not between 1 and 500 then
    raise exception 'invalid_reply';
  end if;
  if not public.story_visible_to(p_story, me, false) then raise exception 'not_allowed'; end if;
  select s.author_id into owner_id from public.stories s where s.id = p_story;
  if owner_id is null or owner_id = me then raise exception 'not_allowed'; end if;
  conversation_id := public.start_dm(owner_id);
  insert into public.messages (conversation_id, sender_id, body)
  values (conversation_id, me, trim(p_body));
  return conversation_id;
end;
$$;

revoke all on function public.create_story(text, text, text, text, text, jsonb, text, integer, jsonb, uuid[]) from public, anon;
revoke all on function public.story_tray() from public, anon;
revoke all on function public.get_user_stories(uuid) from public, anon;
revoke all on function public.get_story_archive(timestamptz, integer) from public, anon;
revoke all on function public.get_highlights(uuid) from public, anon;
revoke all on function public.get_highlight_stories(uuid) from public, anon;
revoke all on function public.mark_story_viewed(uuid) from public, anon;
revoke all on function public.story_viewers(uuid) from public, anon;
revoke all on function public.react_to_story(uuid, text) from public, anon;
revoke all on function public.reply_to_story(uuid, text) from public, anon;
grant execute on function public.create_story(text, text, text, text, text, jsonb, text, integer, jsonb, uuid[]),
  public.story_tray(), public.get_user_stories(uuid), public.get_story_archive(timestamptz, integer),
  public.get_highlights(uuid), public.get_highlight_stories(uuid), public.mark_story_viewed(uuid),
  public.story_viewers(uuid), public.react_to_story(uuid, text), public.reply_to_story(uuid, text)
  to authenticated;
