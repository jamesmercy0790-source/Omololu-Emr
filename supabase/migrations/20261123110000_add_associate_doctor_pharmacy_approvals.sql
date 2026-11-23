alter type public.staff_role add value if not exists 'associate_doctor';
alter type public.staff_role add value if not exists 'pharmacy_staff';

alter table public.staff_profiles drop constraint if exists primary_doctor_must_be_doctor;
alter table public.staff_profiles add constraint primary_doctor_must_be_doctor check (not is_primary_doctor or role='doctor');

create table if not exists public.approval_requests (
 id uuid primary key default gen_random_uuid(),
 requested_by uuid not null references public.staff_profiles(id) on delete restrict,
 request_type text not null check (request_type in ('prescription','referral','questionnaire','clinical_change')),
 patient_id uuid references public.patients(id) on delete restrict,
 title text not null,
 payload jsonb not null default '{}'::jsonb,
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references public.staff_profiles(id) on delete set null,
 reviewed_at timestamptz,
 review_note text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists approval_requests_status_created_idx on public.approval_requests(status,created_at desc);
alter table public.approval_requests enable row level security;
revoke all on public.approval_requests from anon,authenticated,public;
grant select,insert,update on public.approval_requests to authenticated;
drop policy if exists approval_requests_submit_own on public.approval_requests;
create policy approval_requests_submit_own on public.approval_requests for insert to authenticated
 with check(requested_by=(select private.current_staff_id()) and (select private.is_active_staff(array['associate_doctor']::public.staff_role[])));
drop policy if exists approval_requests_read_own_or_primary on public.approval_requests;
create policy approval_requests_read_own_or_primary on public.approval_requests for select to authenticated
 using(requested_by=(select private.current_staff_id()) or exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.is_primary_doctor=true));
drop policy if exists approval_requests_primary_review on public.approval_requests;
create policy approval_requests_primary_review on public.approval_requests for update to authenticated
 using(exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.is_primary_doctor=true))
 with check(exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.is_primary_doctor=true));

drop policy if exists staff_read_patients on public.patients;
create policy staff_read_patients on public.patients for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','pharmacy_staff','records_staff','receptionist','nurse','laboratory_staff']::public.staff_role[])));
drop policy if exists clinical_read_prescriptions on public.prescriptions;
create policy clinical_read_prescriptions on public.prescriptions for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','pharmacy_staff','nurse','records_staff']::public.staff_role[])));
drop policy if exists staff_read_labs on public.laboratory_results;
create policy staff_read_labs on public.laboratory_results for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','laboratory_staff','records_staff','nurse']::public.staff_role[])));
drop policy if exists authorized_read_documents on public.patient_documents;
create policy authorized_read_documents on public.patient_documents for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));
