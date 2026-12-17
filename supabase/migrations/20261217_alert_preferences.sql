alter table public.push_subscriptions
  add column if not exists min_importance smallint not null default 0,
  add column if not exists countries text not null default 'BR,US',
  add column if not exists lead_minutes text not null default '30,5',
  add column if not exists quiet_start time,
  add column if not exists quiet_end time,
  add column if not exists daily_summary boolean not null default false;
