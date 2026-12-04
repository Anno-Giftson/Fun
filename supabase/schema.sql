-- ============================================================================
-- TOYBOX control deck schema
-- Run this in the Supabase SQL editor (or via the Management API).
-- ============================================================================

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.site_config (
  id text primary key default 'main',
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  event text not null,
  payload jsonb not null default '{}'::jsonb,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists site_events_created_at_idx on public.site_events (created_at desc);
create index if not exists site_events_event_idx on public.site_events (event);

-- ----------------------------------------------------------------------------
-- Admin check
-- ----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- updated_at trigger
-- ----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists site_config_touch on public.site_config;
create trigger site_config_touch
before update on public.site_config
for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------
alter table public.admins enable row level security;
alter table public.site_config enable row level security;
alter table public.site_events enable row level security;

drop policy if exists "admins read admins" on public.admins;
create policy "admins read admins"
on public.admins for select to authenticated
using (public.is_admin());

drop policy if exists "config public read" on public.site_config;
create policy "config public read"
on public.site_config for select
using (true);

drop policy if exists "config admin write" on public.site_config;
create policy "config admin write"
on public.site_config for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "events public insert" on public.site_events;
create policy "events public insert"
on public.site_events for insert to anon, authenticated
with check (true);

drop policy if exists "events admin read" on public.site_events;
create policy "events admin read"
on public.site_events for select to authenticated
using (public.is_admin());

drop policy if exists "events admin delete" on public.site_events;
create policy "events admin delete"
on public.site_events for delete to authenticated
using (public.is_admin());

-- ----------------------------------------------------------------------------
-- Grants
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.site_config to anon, authenticated;
grant insert, update, delete on public.site_config to authenticated;
grant insert on public.site_events to anon, authenticated;
grant select, delete on public.site_events to authenticated;
grant select on public.admins to authenticated;

-- Seed the single config row. The frontend merges this with its defaults.
insert into public.site_config (id, data)
values ('main', '{}'::jsonb)
on conflict (id) do nothing;

-- ============================================================================
-- Create/promote the first admin
-- 1. Create the user in Supabase Auth (dashboard → Authentication → Users),
--    or let them sign up through the control deck.
-- 2. Replace the email below and run this:
--
-- insert into public.admins (user_id, email)
-- select id, email from auth.users where email = 'you@example.com'
-- on conflict (user_id) do nothing;
-- ============================================================================
