-- 1:1 audio/video call signalling. Only two active members of a direct chat can use it.
create table if not exists public.call_signals (
  id              bigint generated always as identity primary key,
  call_id         uuid not null,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  recipient_id    uuid not null references public.profiles(id) on delete cascade,
  kind            text not null check (kind in ('offer','answer','end')),
  data            jsonb not null default '{}' check (length(data::text) < 40000),
  created_at      timestamptz not null default now()
);
alter table public.call_signals enable row level security;
revoke all on public.call_signals from anon, authenticated;
grant select, insert, delete on public.call_signals to authenticated;

drop policy if exists call_signals_select on public.call_signals;
create policy call_signals_select on public.call_signals for select to authenticated
  using (auth.uid() in (sender_id, recipient_id));

drop policy if exists call_signals_insert on public.call_signals;
create policy call_signals_insert on public.call_signals for insert to authenticated
  with check (
    sender_id = auth.uid() and recipient_id <> auth.uid() and public.can_send(conversation_id)
    and exists (select 1 from public.conversations c where c.id = conversation_id and not c.is_group)
    and exists (select 1 from public.conversation_members m
                where m.conversation_id = call_signals.conversation_id and m.user_id = recipient_id and m.status = 'active'));

drop policy if exists call_signals_delete on public.call_signals;
create policy call_signals_delete on public.call_signals for delete to authenticated
  using (sender_id = auth.uid());

do $$ begin
  alter publication supabase_realtime add table public.call_signals;
exception when duplicate_object then null; end $$;
