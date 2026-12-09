create table if not exists public.study_devices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade
);
create table if not exists public.study_pairings (
  code uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table public.study_devices enable row level security;
alter table public.study_pairings enable row level security;
revoke all on public.study_devices,public.study_pairings from anon,authenticated;
create or replace function public.study_owner() returns uuid language sql stable security definer set search_path='' as $$
 select coalesce((select d.owner_id from public.study_devices d where d.user_id=auth.uid()),auth.uid())
$$;
create or replace function public.study_make_pair() returns uuid language plpgsql security definer set search_path='' as $$
declare token uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 delete from public.study_pairings where expires_at<now() or owner_id=public.study_owner();
 insert into public.study_pairings(owner_id) values(public.study_owner()) returning code into token;
 return token;
end $$;
create or replace function public.study_use_pair(token uuid) returns void language plpgsql security definer set search_path='' as $$
declare other uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 delete from public.study_pairings where code=token and expires_at>now() returning owner_id into other;
 if other is null then raise exception '配对码无效或已过期'; end if;
 if other=auth.uid() then raise exception '请在另一台设备输入配对码'; end if;
 insert into public.study_devices(user_id,owner_id) values(auth.uid(),other)
 on conflict(user_id) do update set owner_id=excluded.owner_id;
end $$;
revoke all on function public.study_owner(),public.study_make_pair(),public.study_use_pair(uuid) from public,anon;
grant execute on function public.study_owner(),public.study_make_pair(),public.study_use_pair(uuid) to authenticated;
drop policy if exists "read own learning" on public.learning_events;
create policy "read own learning" on public.learning_events for select to authenticated using (owner_id=(select public.study_owner()));
drop policy if exists "append own learning" on public.learning_events;
create policy "append own learning" on public.learning_events for insert to authenticated with check (owner_id=(select public.study_owner()));
