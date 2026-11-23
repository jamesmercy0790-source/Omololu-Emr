create table if not exists public.prescription_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  submitted_by uuid not null references public.staff_profiles(id) on delete restrict,
  payload jsonb not null,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  reviewed_by uuid references public.staff_profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  prescription_id uuid references public.prescriptions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists prescription_requests_queue_idx on public.prescription_requests(status,created_at desc);
alter table public.prescription_requests enable row level security;
revoke all on public.prescription_requests from anon,authenticated,public;
