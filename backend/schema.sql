create table if not exists public.learning_events (
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  event jsonb not null check (jsonb_typeof(event)='object' and length(event::text)<20000 and event->>'id'=event_id::text and event->>'kind' in ('mark','mistake','plan','done','skip','swap')),
  primary key(owner_id,event_id)
);
alter table public.learning_events enable row level security;
revoke all on public.learning_events from anon, authenticated;
grant select,insert on public.learning_events to authenticated;
drop policy if exists "read own learning" on public.learning_events;
create policy "read own learning" on public.learning_events for select to authenticated using ((select auth.uid())=owner_id);
drop policy if exists "append own learning" on public.learning_events;
create policy "append own learning" on public.learning_events for insert to authenticated with check ((select auth.uid())=owner_id);
