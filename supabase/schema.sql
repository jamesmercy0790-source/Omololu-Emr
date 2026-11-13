-- Omololu Health Desk — initial database blueprint.
-- Review and apply only after creating a dedicated Supabase project.
-- This is a schema blueprint; generate a proper Supabase migration before production.

create extension if not exists pgcrypto;
create type public.staff_role as enum ('doctor', 'records_staff', 'laboratory_staff', 'receptionist', 'nurse');
create type public.patient_category as enum ('individual', 'family');
create type public.record_status as enum ('active', 'archived');

create table public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null,
  email text not null,
  role public.staff_role not null default 'records_staff',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.family_groups (
  id uuid primary key default gen_random_uuid(),
  base_card_number text not null unique,
  family_name text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  card_number text not null unique,
  category public.patient_category not null default 'individual',
  family_group_id uuid references public.family_groups(id) on delete restrict,
  family_suffix text,
  full_name text not null,
  date_of_birth date,
  gender text,
  phone text,
  email text,
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  status public.record_status not null default 'active',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_suffix_format check (family_suffix is null or family_suffix ~ '^[a-z]$'),
  constraint family_membership_consistent check (
    (category = 'individual' and family_group_id is null and family_suffix is null)
    or (category = 'family' and family_group_id is not null and family_suffix is not null)
  )
);
create unique index patients_family_suffix_unique
  on public.patients(family_group_id, family_suffix) where family_group_id is not null;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  scheduled_at timestamptz not null,
  reason text,
  status text not null default 'scheduled',
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.encounters (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  clinician_id uuid not null references public.staff_profiles(user_id) on delete restrict,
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

create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  encounter_id uuid references public.encounters(id) on delete set null,
  prescribed_by uuid not null references public.staff_profiles(user_id) on delete restrict,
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
  storage_key text not null,
  original_file_name text not null,
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  uploaded_by uuid not null references public.staff_profiles(user_id) on delete restrict,
  reviewed_by uuid references public.staff_profiles(user_id) on delete restrict,
  reviewed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  document_type text not null,
  storage_key text not null,
  original_file_name text not null,
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  uploaded_by uuid not null references public.staff_profiles(user_id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  patient_id uuid references public.patients(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS on every public table.
alter table public.staff_profiles enable row level security;
alter table public.family_groups enable row level security;
alter table public.patients enable row level security;
alter table public.appointments enable row level security;
alter table public.encounters enable row level security;
alter table public.prescriptions enable row level security;
alter table public.laboratory_results enable row level security;
alter table public.patient_documents enable row level security;
alter table public.audit_logs enable row level security;

-- A staff member can read their own profile; the doctor can view all staff.
create policy "staff_read_own_or_doctor_all" on public.staff_profiles
for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (select 1 from public.staff_profiles me
    where me.user_id = (select auth.uid()) and me.role = 'doctor' and me.is_active = true)
);

-- Clinical data is available only to authenticated, active staff.
create policy "active_staff_read_family_groups" on public.family_groups
for select to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_create_family_groups" on public.family_groups
for insert to authenticated
with check (created_by = (select auth.uid()) and exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_patients" on public.patients
for select to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_create_patients" on public.patients
for insert to authenticated
with check (created_by = (select auth.uid()) and exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_update_patients" on public.patients
for update to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_appointments" on public.appointments
for select to authenticated using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_manage_appointments" on public.appointments
for all to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_encounters" on public.encounters
for select to authenticated using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_manage_encounters" on public.encounters
for all to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_prescriptions" on public.prescriptions
for select to authenticated using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_manage_prescriptions" on public.prescriptions
for all to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_labs" on public.laboratory_results
for select to authenticated using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_manage_labs" on public.laboratory_results
for all to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

create policy "active_staff_read_documents" on public.patient_documents
for select to authenticated using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));
create policy "active_staff_manage_documents" on public.patient_documents
for all to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true))
with check (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.is_active = true));

-- Only the doctor can read audit events. Trusted server routes write audit events.
create policy "doctor_read_audit_logs" on public.audit_logs
for select to authenticated
using (exists (select 1 from public.staff_profiles me where me.user_id = (select auth.uid()) and me.role = 'doctor' and me.is_active = true));

revoke all on all tables in schema public from anon;
grant select on public.staff_profiles to authenticated;
grant select, insert, update on public.family_groups, public.patients, public.appointments,
  public.encounters, public.prescriptions, public.laboratory_results, public.patient_documents to authenticated;
grant select on public.audit_logs to authenticated;
