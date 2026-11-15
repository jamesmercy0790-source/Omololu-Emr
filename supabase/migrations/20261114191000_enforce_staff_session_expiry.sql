create table if not exists public.staff_sessions (
  session_id uuid primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists staff_sessions_auth_user_id_idx on public.staff_sessions(auth_user_id);
alter table public.staff_sessions enable row level security;
revoke all on public.staff_sessions from anon, authenticated, public;
