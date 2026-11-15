create table if not exists public.hospital_branding (
  id integer primary key default 1 check (id = 1),
  logo_storage_key text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff_profiles(id)
);
alter table public.hospital_branding enable row level security;
revoke all on public.hospital_branding from anon, authenticated, public;
