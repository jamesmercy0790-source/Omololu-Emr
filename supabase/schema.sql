-- Omololu Health Desk — initial database blueprint.
-- Dedicated Supabase project required. Review and apply as a versioned migration.
-- Never apply this blueprint to the existing patient booking application's database.

create extension if not exists pgcrypto;

create type public.staff_role as enum ('doctor', 'records_staff', 'laboratory_staff', 'receptionist', 'nurse');
create type public.patient_category as enum ('individual', 'family');
create type public.record_status as enum ('active', 'archived');

-- Keep a durable staff profile even after an Auth account is revoked.
-- Account deletion is implemented as deactivation + auth_user_id set to NULL,
-- so clinical authorship and audit history are preserved.
create table public.staff_profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text not null,
  role public.staff_role not null default 'records_staff',
  is_active boolean not null default true,
  is_primary_doctor boolean not null default false,
  created_by uuid references public.staff_profiles(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint primary_doctor_must_be_doctor check (not is_primary_doctor or role = 'doctor')
);
create unique index one_primary_doctor_only on public.staff_profiles(is_primary_doctor) where is_primary_doctor = true;

create table public.family_groups (
  id uuid primary key default gen_random_uuid(),
  base_card_number text not null unique,
  family_name text,
  created_by uuid not null references public.staff_profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  card_number text not null unique,
  category public.patient_category not null default 'individual',
  family_group_id uuid references public.family_groups(id) on delete restrict,
  family_suffix text,
  family_relationship text check (family_relationship in ('father','mother','son','daughter','child','guardian','other') or family_relationship is null),
  full_name text not null,
  date_of_birth date,
  gender text,
  phone text,
  email text,
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  status public.record_status not null default 'active',
  created_by uuid not null references public.staff_profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_suffix_format check (family_suffix is null or family_suffix ~ '^[a-z]$'),
  constraint family_membership_consistent check (
    (category = 'individual' and family_group_id is null and family_suffix is null)
    or (category = 'family' and family_group_id is not null and family_suffix is not null)
  ),
  constraint family_relationship_consistent check (
    (category = 'individual' and family_relationship is null)
    or (category = 'family' and family_relationship is not null)
  )
);
create unique index patients_family_suffix_unique
  on public.patients(family_group_id, family_suffix) where family_group_id is not null;
create index patients_name_search on public.patients using gin (to_tsvector('simple', full_name));
create index patients_card_number_search on public.patients(card_number);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  scheduled_at timestamptz not null,
  reason text,
  status text not null default 'scheduled',
  notes text,
  created_by uuid not null references public.staff_profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index appointments_schedule_idx on public.appointments(scheduled_at);

create table public.encounters (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  clinician_id uuid not null references public.staff_profiles(id) on delete restrict,
  encounter_date timestamptz not null default now(),
  chief_complaint text,
  history_of_present_illness text,
  examination_notes text,
  diagnosis text,
  treatment_plan text,
  follow_up_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index encounters_patient_date_idx on public.encounters(patient_id, encounter_date desc);

create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  encounter_id uuid references public.encounters(id) on delete set null,
  prescribed_by uuid not null references public.staff_profiles(id) on delete restrict,
  medication_name text not null,
  dosage text,
  frequency text,
  duration text,
  instructions text,
  created_at timestamptz not null default now()
);

create table public.laboratory_results (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  encounter_id uuid references public.encounters(id) on delete set null,
  test_name text not null,
  result_date date not null default current_date,
  storage_key text not null unique,
  original_file_name text not null,
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  uploaded_by uuid not null references public.staff_profiles(id) on delete restrict,
  reviewed_by uuid references public.staff_profiles(id) on delete restrict,
  reviewed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);
create index laboratory_patient_date_idx on public.laboratory_results(patient_id, result_date desc);

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  document_type text not null,
  storage_key text not null unique,
  original_file_name text not null,
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  uploaded_by uuid not null references public.staff_profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_staff_id uuid references public.staff_profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  patient_id uuid references public.patients(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);

-- Helper functions live outside exposed schemas. SECURITY DEFINER is used only
-- to avoid recursive RLS lookups against staff_profiles; the function body
-- derives identity exclusively from auth.uid() and has a locked search_path.
create schema if not exists private;

create or replace function private.is_active_staff(allowed_roles public.staff_role[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles sp
    where sp.auth_user_id = (select auth.uid())
      and sp.is_active = true
      and (allowed_roles is null or sp.role = any(allowed_roles))
  );
$$;

create or replace function private.current_staff_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select sp.id from public.staff_profiles sp
  where sp.auth_user_id = (select auth.uid()) and sp.is_active = true
  limit 1;
$$;

revoke all on function private.is_active_staff(public.staff_role[]) from public, anon;
revoke all on function private.current_staff_id() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_active_staff(public.staff_role[]) to authenticated;
grant execute on function private.current_staff_id() to authenticated;

-- Enable RLS on every table exposed through the Data API.
alter table public.staff_profiles enable row level security;
alter table public.family_groups enable row level security;
alter table public.patients enable row level security;
alter table public.appointments enable row level security;
alter table public.encounters enable row level security;
alter table public.prescriptions enable row level security;
alter table public.laboratory_results enable row level security;
alter table public.patient_documents enable row level security;
alter table public.audit_logs enable row level security;

-- Staff can read their own profile; only an active doctor can list all staff.
create policy "staff_read_own_or_doctor_all" on public.staff_profiles
for select to authenticated
using (auth_user_id = (select auth.uid()) or (select private.is_active_staff(array['doctor']::public.staff_role[])));

-- Family and patient identity access.
create policy "permitted_staff_read_family_groups" on public.family_groups
for select to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse','laboratory_staff']::public.staff_role[])));
create policy "permitted_staff_create_family_groups" on public.family_groups
for insert to authenticated
with check (
  created_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[]))
);

create policy "permitted_staff_read_patients" on public.patients
for select to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse','laboratory_staff']::public.staff_role[])));
create policy "permitted_staff_create_patients" on public.patients
for insert to authenticated
with check (
  created_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[]))
);
create policy "permitted_staff_update_patients" on public.patients
for update to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[])))
with check ((select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[])));

-- Appointments are managed by the doctor, reception and authorized clinical staff.
create policy "permitted_staff_read_appointments" on public.appointments
for select to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse']::public.staff_role[])));
create policy "permitted_staff_manage_appointments" on public.appointments
for all to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse']::public.staff_role[])))
with check (
  created_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','records_staff','receptionist','nurse']::public.staff_role[]))
);

-- Clinical encounters are readable by doctor, nurse and records staff; only doctor/nurse write.
create policy "clinical_staff_read_encounters" on public.encounters
for select to authenticated
using ((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
create policy "clinicians_manage_encounters" on public.encounters
for all to authenticated
using ((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])))
with check (
  clinician_id = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))
);

-- Prescriptions are visible to doctor/nurse/records staff; doctor alone can create or amend.
create policy "clinical_staff_read_prescriptions" on public.prescriptions
for select to authenticated
using ((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
create policy "doctor_manage_prescriptions" on public.prescriptions
for all to authenticated
using ((select private.is_active_staff(array['doctor']::public.staff_role[])))
with check (
  prescribed_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor']::public.staff_role[]))
);

-- Lab staff can upload results; doctor can review them; authorized staff can read.
create policy "authorized_staff_read_labs" on public.laboratory_results
for select to authenticated
using ((select private.is_active_staff(array['doctor','laboratory_staff','records_staff','nurse']::public.staff_role[])));
create policy "lab_staff_upload_results" on public.laboratory_results
for insert to authenticated
with check (
  uploaded_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','laboratory_staff']::public.staff_role[]))
);
create policy "doctor_review_results" on public.laboratory_results
for update to authenticated
using ((select private.is_active_staff(array['doctor']::public.staff_role[])))
with check ((select private.is_active_staff(array['doctor']::public.staff_role[])));

create policy "authorized_staff_read_documents" on public.patient_documents
for select to authenticated
using ((select private.is_active_staff(array['doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));
create policy "authorized_staff_upload_documents" on public.patient_documents
for insert to authenticated
with check (
  uploaded_by = (select private.current_staff_id())
  and (select private.is_active_staff(array['doctor','records_staff','laboratory_staff','nurse']::public.staff_role[]))
);

-- Only the doctor can read audit events. Trusted server routes write audit events.
create policy "doctor_read_audit_logs" on public.audit_logs
for select to authenticated
using ((select private.is_active_staff(array['doctor']::public.staff_role[])));

revoke all on all tables in schema public from anon;
grant select on public.staff_profiles to authenticated;
grant select, insert on public.family_groups to authenticated;
grant select, insert, update on public.patients to authenticated;
grant select, insert, update on public.appointments to authenticated;
grant select, insert, update on public.encounters to authenticated;
grant select, insert, update on public.prescriptions to authenticated;
grant select, insert, update on public.laboratory_results to authenticated;
grant select, insert on public.patient_documents to authenticated;
grant select on public.audit_logs to authenticated;

-- IMPORTANT: staff account provisioning, deactivation and deletion must use a
-- server-only admin operation with a doctor-role check and an audit event.
-- Do not grant authenticated users direct INSERT/UPDATE/DELETE on staff_profiles.
