create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "users_own_push_subscriptions" on public.push_subscriptions;
create policy "users_own_push_subscriptions"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.push_vapid_keys (
  id integer primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table public.push_vapid_keys enable row level security;

create table if not exists public.economic_calendar_cache (
  id integer primary key check (id = 1),
  payload jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default 'epoch'::timestamptz
);
alter table public.economic_calendar_cache enable row level security;

create table if not exists public.economic_alerts_sent (
  event_key text not null,
  lead_minutes integer not null check (lead_minutes in (5, 30)),
  event_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (event_key, lead_minutes)
);
alter table public.economic_alerts_sent enable row level security;

create index if not exists economic_alerts_sent_event_at_idx
  on public.economic_alerts_sent (event_at);
