create table if not exists public.cloud_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'Backup manual',
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists cloud_backups_user_created_idx
  on public.cloud_backups(user_id, created_at desc);
alter table public.cloud_backups enable row level security;
drop policy if exists "users_own_cloud_backups" on public.cloud_backups;
create policy "users_own_cloud_backups"
on public.cloud_backups for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
