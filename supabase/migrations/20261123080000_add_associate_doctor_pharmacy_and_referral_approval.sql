alter type public.staff_role add value if not exists 'associate_doctor';
alter type public.staff_role add value if not exists 'pharmacy_staff';

create or replace function private.is_active_staff(allowed_roles public.staff_role[] default null)
returns boolean language sql stable security definer set search_path=''
as $fn$
  select exists(
    select 1 from public.staff_profiles sp
    where sp.auth_user_id=(select auth.uid())
      and sp.is_active=true
      and (
        allowed_roles is null
        or sp.role=any(allowed_roles)
        or (sp.role::text='associate_doctor' and 'doctor'=any(allowed_roles::text[]))
      )
  );
$fn$;

create table if not exists public.referral_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  submitted_by uuid not null references public.staff_profiles(id) on delete restrict,
  payload jsonb not null,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  reviewed_by uuid references public.staff_profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  document_id uuid references public.patient_documents(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists referral_requests_queue_idx on public.referral_requests(status,created_at desc);
alter table public.referral_requests enable row level security;
revoke all on public.referral_requests from anon,authenticated,public;

drop policy if exists pharmacy_read_patient_demographics on public.patients;
create policy pharmacy_read_patient_demographics on public.patients
for select to authenticated using (
  exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.role::text='pharmacy_staff')
);

drop policy if exists pharmacy_read_prescriptions on public.prescriptions;
create policy pharmacy_read_prescriptions on public.prescriptions
for select to authenticated using (
  exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.role::text='pharmacy_staff')
);
