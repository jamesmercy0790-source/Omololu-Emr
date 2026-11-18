create table if not exists public.patient_card_number_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  old_card_number text not null,
  new_card_number text not null,
  requested_by uuid not null references public.staff_profiles(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references public.staff_profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists patient_card_number_requests_pending_idx
  on public.patient_card_number_requests(status, created_at)
  where status = 'pending';
create unique index if not exists patient_card_number_requests_one_pending_per_patient
  on public.patient_card_number_requests(patient_id)
  where status = 'pending';
alter table public.patient_card_number_requests enable row level security;
