alter type public.staff_role add value if not exists 'pharmacy_staff';

create table if not exists public.doctor_approval_requests (
  id uuid primary key default gen_random_uuid(),
  request_type text not null check (request_type = any (array[
    'prescription.create','referral.create','appointment.update','patient.update',
    'questionnaire.create','medication.create','medication.update'
  ])),
  payload jsonb not null default '{}'::jsonb,
  requested_by uuid not null references public.staff_profiles(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references public.staff_profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create index if not exists doctor_approval_requests_pending_idx on public.doctor_approval_requests(status,created_at);
alter table public.doctor_approval_requests enable row level security;
drop policy if exists doctor_approval_read_own_or_primary on public.doctor_approval_requests;
create policy doctor_approval_read_own_or_primary on public.doctor_approval_requests for select to authenticated
using (requested_by=(select private.current_staff_id()) or (select private.is_active_staff(array['doctor'::public.staff_role])) and exists(select 1 from public.staff_profiles p where p.id=(select private.current_staff_id()) and p.is_primary_doctor));
drop policy if exists associate_doctor_submit_approval on public.doctor_approval_requests;
create policy associate_doctor_submit_approval on public.doctor_approval_requests for insert to authenticated
with check (requested_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor'::public.staff_role])) and not exists(select 1 from public.staff_profiles p where p.id=(select private.current_staff_id()) and p.is_primary_doctor));
drop policy if exists primary_doctor_review_approval on public.doctor_approval_requests;
create policy primary_doctor_review_approval on public.doctor_approval_requests for update to authenticated
using ((select private.is_active_staff(array['doctor'::public.staff_role])) and exists(select 1 from public.staff_profiles p where p.id=(select private.current_staff_id()) and p.is_primary_doctor))
with check ((select private.is_active_staff(array['doctor'::public.staff_role])) and exists(select 1 from public.staff_profiles p where p.id=(select private.current_staff_id()) and p.is_primary_doctor));
grant select,insert,update on public.doctor_approval_requests to authenticated;
