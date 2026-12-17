-- Canonical schema snapshot for Omololu Health Desk.
-- Applied to Supabase project qifrtvhccpzcnvaigupa.
-- Source of truth: versioned migrations in supabase/migrations/.
-- Apply new environments in migration order; never apply this snapshot to the booking project.

create extension if not exists pgcrypto;
create schema if not exists private;

do $$ begin create type public.staff_role as enum ('doctor','records_staff','laboratory_staff','receptionist','nurse'); exception when duplicate_object then null; end $$;
do $$ begin create type public.patient_category as enum ('individual','family'); exception when duplicate_object then null; end $$;
do $$ begin create type public.record_status as enum ('active','archived'); exception when duplicate_object then null; end $$;
do $$ begin create type public.appointment_status as enum ('scheduled','confirmed','checked_in','in_progress','completed','cancelled','no_show'); exception when duplicate_object then null; end $$;
do $$ begin create type public.encounter_status as enum ('draft','signed','amended'); exception when duplicate_object then null; end $$;

create table if not exists public.staff_profiles (
 id uuid primary key default gen_random_uuid(),
 auth_user_id uuid unique references auth.users(id) on delete set null,
 full_name text not null,
 email text not null unique,
 role public.staff_role not null default 'records_staff',
 is_active boolean not null default true,
 is_primary_doctor boolean not null default false,
 phone text,
 qualifications text,
 signature text,
 created_by uuid references public.staff_profiles(id) on delete set null,
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint primary_doctor_must_be_doctor check (not is_primary_doctor or role='doctor')
);
create unique index if not exists one_primary_doctor_only on public.staff_profiles(is_primary_doctor) where is_primary_doctor=true;

create table if not exists public.family_groups (
 id uuid primary key default gen_random_uuid(),
 base_card_number text not null unique,
 family_name text,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);

create table if not exists public.patients (
 id uuid primary key default gen_random_uuid(),
 card_number text not null unique,
 category public.patient_category not null default 'individual',
 family_group_id uuid references public.family_groups(id) on delete restrict,
 family_suffix text,
 family_relationship text,
 full_name text not null,
 date_of_birth date,
 gender text,
 phone text,
 email text,
 address text,
 occupation text,
 marital_status text,
 blood_group text,
 genotype text,
 insurance_provider text,
 insurance_number text,
 emergency_contact_name text,
 emergency_contact_relationship text,
 emergency_contact_phone text,
 status public.record_status not null default 'active',
 notes text,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint patient_family_consistent check (
  (category='individual' and family_group_id is null and family_suffix is null and family_relationship is null)
  or (category='family' and family_group_id is not null and family_suffix ~ '^[a-z]$' and family_relationship is not null)
 )
);
create unique index if not exists patients_family_suffix_unique on public.patients(family_group_id,family_suffix) where family_group_id is not null;
create index if not exists patients_name_search on public.patients using gin(to_tsvector('simple',full_name));
create index if not exists patients_card_number_search on public.patients(card_number);

create table if not exists public.appointments (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 scheduled_at timestamptz not null,
 duration_minutes integer not null default 30 check(duration_minutes between 5 and 480),
 reason text,
 status public.appointment_status not null default 'scheduled',
 notes text,
 assigned_to uuid references public.staff_profiles(id) on delete set null,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists appointments_schedule_idx on public.appointments(scheduled_at);
create index if not exists appointments_patient_idx on public.appointments(patient_id,scheduled_at desc);

create table if not exists public.encounters (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 appointment_id uuid references public.appointments(id) on delete set null,
 clinician_id uuid not null references public.staff_profiles(id) on delete restrict,
 encounter_date timestamptz not null default now(),
 chief_complaint text,
 history_of_present_illness text,
 review_of_systems jsonb not null default '{}'::jsonb,
 examination_notes text,
 assessment text,
 diagnosis text,
 treatment_plan text,
 follow_up_date date,
 status public.encounter_status not null default 'draft',
 signed_at timestamptz,
 signed_by uuid references public.staff_profiles(id) on delete restrict,
 amendment_reason text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists encounters_patient_date_idx on public.encounters(patient_id,encounter_date desc);

create table if not exists public.patient_vitals (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 encounter_id uuid references public.encounters(id) on delete set null,
 measured_at timestamptz not null default now(),
 height_cm numeric(6,2) check(height_cm between 20 and 260),
 weight_kg numeric(6,2) check(weight_kg between 0.5 and 500),
 bmi numeric(5,2),
 temperature_c numeric(4,1),
 systolic_bp integer check(systolic_bp between 40 and 300),
 diastolic_bp integer check(diastolic_bp between 20 and 200),
 pulse_bpm integer check(pulse_bpm between 20 and 250),
 respiratory_rate integer check(respiratory_rate between 4 and 80),
 oxygen_saturation numeric(5,2) check(oxygen_saturation between 0 and 100),
 blood_glucose numeric(6,2),
 notes text,
 recorded_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);
create index if not exists patient_vitals_history_idx on public.patient_vitals(patient_id,measured_at desc);

create table if not exists public.patient_allergies (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 allergen text not null,
 reaction text,
 severity text check(severity in ('mild','moderate','severe','unknown')),
 notes text,
 recorded_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.patient_conditions (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 condition_name text not null,
 code text,
 category text,
 onset_date date,
 resolved_date date,
 status text not null default 'active' check(status in ('active','resolved','inactive')),
 notes text,
 recorded_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.diagnosis_catalog (
 id uuid primary key default gen_random_uuid(),
 code text unique,
 name text not null,
 description text,
 category text,
 is_active boolean not null default true
);

create table if not exists public.encounter_diagnoses (
 id uuid primary key default gen_random_uuid(),
 encounter_id uuid not null references public.encounters(id) on delete cascade,
 patient_id uuid not null references public.patients(id) on delete restrict,
 diagnosis_id uuid references public.diagnosis_catalog(id) on delete set null,
 diagnosis_name text not null,
 code text,
 is_primary boolean not null default false,
 notes text,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);

create table if not exists public.prescriptions (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 encounter_id uuid references public.encounters(id) on delete set null,
 prescribed_by uuid not null references public.staff_profiles(id) on delete restrict,
 medication_name text not null,
 dosage text,
 route text,
 frequency text,
 duration text,
 quantity text,
 refills integer not null default 0 check(refills between 0 and 20),
 instructions text,
 status text not null default 'active' check(status in ('active','completed','discontinued')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists prescriptions_patient_idx on public.prescriptions(patient_id,created_at desc);

create table if not exists public.laboratory_results (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 encounter_id uuid references public.encounters(id) on delete set null,
 test_name text not null,
 category text,
 laboratory_name text,
 result_date date not null default current_date,
 status text not null default 'uploaded' check(status in ('requested','pending','uploaded','reviewed')),
 storage_key text not null unique,
 original_file_name text not null,
 content_type text not null,
 file_size_bytes bigint not null check(file_size_bytes>0),
 uploaded_by uuid not null references public.staff_profiles(id) on delete restrict,
 reviewed_by uuid references public.staff_profiles(id) on delete restrict,
 reviewed_at timestamptz,
 notes text,
 created_at timestamptz not null default now()
);
create index if not exists laboratory_patient_date_idx on public.laboratory_results(patient_id,result_date desc);

create table if not exists public.patient_documents (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 document_type text not null,
 description text,
 storage_key text not null unique,
 original_file_name text not null,
 content_type text not null,
 file_size_bytes bigint not null check(file_size_bytes>0),
 uploaded_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);

create table if not exists public.family_history (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null references public.patients(id) on delete restrict,
 relationship text not null,
 family_member_name text,
 condition_name text not null,
 age_at_diagnosis integer,
 notes text,
 recorded_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);

create table if not exists public.questionnaires (
 id uuid primary key default gen_random_uuid(),
 title text not null,
 description text,
 schema jsonb not null default '[]'::jsonb,
 is_active boolean not null default true,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.questionnaire_responses (
 id uuid primary key default gen_random_uuid(),
 questionnaire_id uuid not null references public.questionnaires(id) on delete restrict,
 patient_id uuid not null references public.patients(id) on delete restrict,
 encounter_id uuid references public.encounters(id) on delete set null,
 answers jsonb not null default '{}'::jsonb,
 score numeric(8,2),
 severity text,
 completed_by uuid not null references public.staff_profiles(id) on delete restrict,
 completed_at timestamptz not null default now()
);

create table if not exists public.note_templates (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 category text not null default 'consultation',
 content jsonb not null default '{}'::jsonb,
 is_active boolean not null default true,
 created_by uuid not null references public.staff_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
 id bigint generated always as identity primary key,
 actor_staff_id uuid references public.staff_profiles(id) on delete set null,
 action text not null,
 entity_type text not null,
 entity_id text,
 patient_id uuid references public.patients(id) on delete set null,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);

create or replace function private.is_active_staff(allowed_roles public.staff_role[] default null)
returns boolean language sql stable security definer set search_path=''
as $fn$ select exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and (allowed_roles is null or sp.role=any(allowed_roles))); $fn$;
create or replace function private.current_staff_id()
returns uuid language sql stable security definer set search_path=''
as $fn$ select sp.id from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true limit 1; $fn$;
revoke all on function private.is_active_staff(public.staff_role[]) from public,anon;
revoke all on function private.current_staff_id() from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.is_active_staff(public.staff_role[]) to authenticated;
grant execute on function private.current_staff_id() to authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path='' as $fn$ begin new.updated_at=now(); return new; end; $fn$;
do $$
declare t text;
begin
 foreach t in array array['staff_profiles','patients','appointments','encounters','patient_allergies','patient_conditions','prescriptions','questionnaires','note_templates'] loop
  execute format('drop trigger if exists set_updated_at on public.%I',t);
  execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',t);
 end loop;
end $$;

alter table public.staff_profiles enable row level security;
alter table public.family_groups enable row level security;
alter table public.patients enable row level security;
alter table public.appointments enable row level security;
alter table public.encounters enable row level security;
alter table public.patient_vitals enable row level security;
alter table public.patient_allergies enable row level security;
alter table public.patient_conditions enable row level security;
alter table public.diagnosis_catalog enable row level security;
alter table public.encounter_diagnoses enable row level security;
alter table public.prescriptions enable row level security;
alter table public.laboratory_results enable row level security;
alter table public.patient_documents enable row level security;
alter table public.family_history enable row level security;
alter table public.questionnaires enable row level security;
alter table public.questionnaire_responses enable row level security;
alter table public.note_templates enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists staff_read_own_or_doctor_all on public.staff_profiles;
create policy staff_read_own_or_doctor_all on public.staff_profiles for select to authenticated using(auth_user_id=(select auth.uid()) or (select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists staff_read_families on public.family_groups;
create policy staff_read_families on public.family_groups for select to authenticated using((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse','laboratory_staff']::public.staff_role[])));
drop policy if exists staff_create_families on public.family_groups;
create policy staff_create_families on public.family_groups for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[])));

drop policy if exists staff_read_patients on public.patients;
create policy staff_read_patients on public.patients for select to authenticated using((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse','laboratory_staff']::public.staff_role[])));
drop policy if exists staff_create_patients on public.patients;
create policy staff_create_patients on public.patients for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[])));
drop policy if exists staff_update_patients on public.patients;
create policy staff_update_patients on public.patients for update to authenticated using((select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','records_staff','receptionist']::public.staff_role[])));

drop policy if exists staff_read_appointments on public.appointments;
create policy staff_read_appointments on public.appointments for select to authenticated using((select private.is_active_staff(array['doctor','records_staff','receptionist','nurse']::public.staff_role[])));
drop policy if exists staff_create_appointments on public.appointments;
create policy staff_create_appointments on public.appointments for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','receptionist']::public.staff_role[])));
drop policy if exists staff_update_appointments on public.appointments;
create policy staff_update_appointments on public.appointments for update to authenticated using((select private.is_active_staff(array['doctor','receptionist']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','receptionist']::public.staff_role[])));
drop policy if exists doctor_delete_appointments on public.appointments;
create policy doctor_delete_appointments on public.appointments for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists clinical_read_encounters on public.encounters;
create policy clinical_read_encounters on public.encounters for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_encounters on public.encounters;
create policy clinicians_create_encounters on public.encounters for insert to authenticated with check(clinician_id=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
drop policy if exists clinicians_update_encounters on public.encounters;
create policy clinicians_update_encounters on public.encounters for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_vitals on public.patient_vitals;
create policy clinical_read_vitals on public.patient_vitals for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_vitals on public.patient_vitals;
create policy clinicians_create_vitals on public.patient_vitals for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_allergies on public.patient_allergies;
create policy clinical_read_allergies on public.patient_allergies for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_allergies on public.patient_allergies;
create policy clinicians_manage_allergies on public.patient_allergies for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_conditions on public.patient_conditions;
create policy clinical_read_conditions on public.patient_conditions for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_conditions on public.patient_conditions;
create policy clinicians_manage_conditions on public.patient_conditions for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists staff_read_diagnosis_catalog on public.diagnosis_catalog;
create policy staff_read_diagnosis_catalog on public.diagnosis_catalog for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_read_encounter_diagnoses on public.encounter_diagnoses;
create policy clinicians_read_encounter_diagnoses on public.encounter_diagnoses for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_encounter_diagnoses on public.encounter_diagnoses;
create policy clinicians_create_encounter_diagnoses on public.encounter_diagnoses for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_prescriptions on public.prescriptions;
create policy clinical_read_prescriptions on public.prescriptions for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists doctor_create_prescriptions on public.prescriptions;
create policy doctor_create_prescriptions on public.prescriptions for insert to authenticated with check(prescribed_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
drop policy if exists doctor_update_prescriptions on public.prescriptions;
create policy doctor_update_prescriptions on public.prescriptions for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));
drop policy if exists doctor_delete_prescriptions on public.prescriptions;
create policy doctor_delete_prescriptions on public.prescriptions for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists authorized_read_labs on public.laboratory_results;
create policy authorized_read_labs on public.laboratory_results for select to authenticated using((select private.is_active_staff(array['doctor','laboratory_staff','records_staff','nurse']::public.staff_role[])));
drop policy if exists lab_upload_results on public.laboratory_results;
create policy lab_upload_results on public.laboratory_results for insert to authenticated with check(uploaded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','laboratory_staff']::public.staff_role[])));
drop policy if exists doctor_review_labs on public.laboratory_results;
create policy doctor_review_labs on public.laboratory_results for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists authorized_read_documents on public.patient_documents;
create policy authorized_read_documents on public.patient_documents for select to authenticated using((select private.is_active_staff(array['doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));
drop policy if exists authorized_upload_documents on public.patient_documents;
create policy authorized_upload_documents on public.patient_documents for insert to authenticated with check(uploaded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));

drop policy if exists clinical_read_family_history on public.family_history;
create policy clinical_read_family_history on public.family_history for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_family_history on public.family_history;
create policy clinicians_manage_family_history on public.family_history for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists staff_read_questionnaires on public.questionnaires;
create policy staff_read_questionnaires on public.questionnaires for select to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
drop policy if exists doctor_manage_questionnaires on public.questionnaires;
create policy doctor_manage_questionnaires on public.questionnaires for all to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
drop policy if exists clinical_read_questionnaire_responses on public.questionnaire_responses;
create policy clinical_read_questionnaire_responses on public.questionnaire_responses for select to authenticated using((select private.is_active_staff(array['doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_questionnaire_responses on public.questionnaire_responses;
create policy clinicians_create_questionnaire_responses on public.questionnaire_responses for insert to authenticated with check(completed_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists staff_read_note_templates on public.note_templates;
create policy staff_read_note_templates on public.note_templates for select to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
drop policy if exists doctor_manage_note_templates on public.note_templates;
create policy doctor_manage_note_templates on public.note_templates for all to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists doctor_read_audit_logs on public.audit_logs;
create policy doctor_read_audit_logs on public.audit_logs for select to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select on public.staff_profiles to authenticated;
grant select,insert on public.family_groups to authenticated;
grant select,insert,update on public.patients to authenticated;
grant select,insert,update,delete on public.appointments to authenticated;
grant select,insert,update on public.encounters to authenticated;
grant select,insert on public.patient_vitals to authenticated;
grant select,insert,update,delete on public.patient_allergies to authenticated;
grant select,insert,update,delete on public.patient_conditions to authenticated;
grant select on public.diagnosis_catalog to authenticated;
grant select,insert on public.encounter_diagnoses to authenticated;
grant select,insert,update,delete on public.prescriptions to authenticated;
grant select,insert,update on public.laboratory_results to authenticated;
grant select,insert on public.patient_documents to authenticated;
grant select,insert,update,delete on public.family_history to authenticated;
grant select,insert,update,delete on public.questionnaires to authenticated;
grant select,insert on public.questionnaire_responses to authenticated;
grant select,insert,update,delete on public.note_templates to authenticated;
grant select on public.audit_logs to authenticated;


-- Performance indexes and final RLS policy refinements.
create index if not exists appointments_assigned_to_idx on public.appointments(assigned_to);
create index if not exists appointments_created_by_idx on public.appointments(created_by);
create index if not exists audit_logs_actor_idx on public.audit_logs(actor_staff_id);
create index if not exists audit_logs_patient_idx on public.audit_logs(patient_id);
create index if not exists encounter_diagnoses_created_by_idx on public.encounter_diagnoses(created_by);
create index if not exists encounter_diagnoses_diagnosis_idx on public.encounter_diagnoses(diagnosis_id);
create index if not exists encounter_diagnoses_encounter_idx on public.encounter_diagnoses(encounter_id);
create index if not exists encounter_diagnoses_patient_idx on public.encounter_diagnoses(patient_id);
create index if not exists encounters_appointment_idx on public.encounters(appointment_id);
create index if not exists encounters_clinician_idx on public.encounters(clinician_id);
create index if not exists encounters_signed_by_idx on public.encounters(signed_by);
create index if not exists family_groups_created_by_idx on public.family_groups(created_by);
create index if not exists family_history_patient_idx on public.family_history(patient_id);
create index if not exists family_history_recorded_by_idx on public.family_history(recorded_by);
create index if not exists laboratory_results_encounter_idx on public.laboratory_results(encounter_id);
create index if not exists laboratory_results_reviewed_by_idx on public.laboratory_results(reviewed_by);
create index if not exists laboratory_results_uploaded_by_idx on public.laboratory_results(uploaded_by);
create index if not exists note_templates_created_by_idx on public.note_templates(created_by);
create index if not exists patient_allergies_patient_idx on public.patient_allergies(patient_id);
create index if not exists patient_allergies_recorded_by_idx on public.patient_allergies(recorded_by);
create index if not exists patient_conditions_patient_idx on public.patient_conditions(patient_id);
create index if not exists patient_conditions_recorded_by_idx on public.patient_conditions(recorded_by);
create index if not exists patient_documents_patient_idx on public.patient_documents(patient_id);
create index if not exists patient_documents_uploaded_by_idx on public.patient_documents(uploaded_by);
create index if not exists patient_vitals_encounter_idx on public.patient_vitals(encounter_id);
create index if not exists patient_vitals_recorded_by_idx on public.patient_vitals(recorded_by);
create index if not exists patients_created_by_idx on public.patients(created_by);
create index if not exists prescriptions_encounter_idx on public.prescriptions(encounter_id);
create index if not exists prescriptions_prescribed_by_idx on public.prescriptions(prescribed_by);
create index if not exists questionnaire_responses_completed_by_idx on public.questionnaire_responses(completed_by);
create index if not exists questionnaire_responses_encounter_idx on public.questionnaire_responses(encounter_id);
create index if not exists questionnaire_responses_patient_idx on public.questionnaire_responses(patient_id);
create index if not exists questionnaire_responses_questionnaire_idx on public.questionnaire_responses(questionnaire_id);
create index if not exists questionnaires_created_by_idx on public.questionnaires(created_by);
create index if not exists staff_profiles_created_by_idx on public.staff_profiles(created_by);

-- Replace FOR ALL policies with operation-specific policies to avoid accidental SELECT overlap.
drop policy if exists clinicians_manage_allergies on public.patient_allergies;
create policy clinicians_insert_allergies on public.patient_allergies for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_allergies on public.patient_allergies for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_allergies on public.patient_allergies for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists clinicians_manage_conditions on public.patient_conditions;
create policy clinicians_insert_conditions on public.patient_conditions for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_conditions on public.patient_conditions for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_conditions on public.patient_conditions for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists clinicians_manage_family_history on public.family_history;
create policy clinicians_insert_family_history on public.family_history for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_family_history on public.family_history for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_family_history on public.family_history for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists doctor_manage_questionnaires on public.questionnaires;
create policy doctor_insert_questionnaires on public.questionnaires for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_update_questionnaires on public.questionnaires for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_delete_questionnaires on public.questionnaires for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists doctor_manage_note_templates on public.note_templates;
create policy doctor_insert_note_templates on public.note_templates for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_update_note_templates on public.note_templates for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_delete_note_templates on public.note_templates for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));


-- Column-level grants to protect clinical record authorship and ownership.
revoke update on public.patients, public.appointments, public.encounters, public.patient_allergies, public.patient_conditions, public.prescriptions, public.laboratory_results, public.family_history, public.questionnaires, public.note_templates from authenticated;

grant update (full_name,date_of_birth,gender,phone,email,address,occupation,marital_status,blood_group,genotype,insurance_provider,insurance_number,emergency_contact_name,emergency_contact_relationship,emergency_contact_phone,notes,status) on public.patients to authenticated;
grant update (scheduled_at,duration_minutes,reason,status,notes,assigned_to) on public.appointments to authenticated;
grant update (chief_complaint,history_of_present_illness,review_of_systems,examination_notes,assessment,diagnosis,treatment_plan,follow_up_date,status,signed_at,signed_by) on public.encounters to authenticated;
grant update (status,reviewed_by,reviewed_at,notes) on public.laboratory_results to authenticated;

-- The following tables currently expose no update workflow to the browser.
-- Keep them insert/read-only until an audited update endpoint is introduced.


-- Only the doctor can sign a consultation; signatures are server-side.
revoke update (status,signed_at,signed_by) on public.encounters from authenticated;


-- Common ICD-10 diagnosis reference entries. This is a starter catalogue, not a full ICD-10 database.
insert into public.diagnosis_catalog(code,name,category,is_active) values
('A09','Other gastroenteritis and colitis of infectious and unspecified origin','Digestive',true),
('B34.9','Viral infection, unspecified','Infectious disease',true),
('D50.9','Iron deficiency anaemia, unspecified','Haematology',true),
('E11.9','Type 2 diabetes mellitus without complications','Endocrine',true),
('E78.5','Hyperlipidaemia, unspecified','Metabolic',true),
('I10','Essential (primary) hypertension','Cardiovascular',true),
('J06.9','Acute upper respiratory infection, unspecified','Respiratory',true),
('J18.9','Pneumonia, unspecified organism','Respiratory',true),
('J45','Asthma','Respiratory',true),
('K21.9','Gastro-oesophageal reflux disease without oesophagitis','Digestive',true),
('M54.5','Low back pain','Musculoskeletal',true),
('N39.0','Urinary tract infection, site not specified','Genitourinary',true),
('R05','Cough','Symptoms and signs',true),
('R10.9','Unspecified abdominal pain','Symptoms and signs',true),
('R50.9','Fever, unspecified','Symptoms and signs',true),
('R51','Headache','Symptoms and signs',true),
('Z00.0','General medical examination','Health services',true)
on conflict(code) do update set name=excluded.name,category=excluded.category,is_active=true;


-- Database-enforced no-overlap constraint for active appointment slots.
alter table public.appointments add column if not exists appointment_window tstzrange;

create or replace function public.set_appointment_window()
returns trigger language plpgsql set search_path='' as $fn$
begin
  new.appointment_window := pg_catalog.tstzrange(
    new.scheduled_at,
    new.scheduled_at + pg_catalog.make_interval(mins => new.duration_minutes),
    '[)'
  );
  return new;
end;
$fn$;

drop trigger if exists set_appointment_window on public.appointments;
create trigger set_appointment_window
before insert or update of scheduled_at,duration_minutes,status on public.appointments
for each row execute function public.set_appointment_window();

update public.appointments
set appointment_window = pg_catalog.tstzrange(
  scheduled_at,
  scheduled_at + pg_catalog.make_interval(mins => duration_minutes),
  '[)'
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname='appointments_no_overlapping_active_slots' and conrelid='public.appointments'::regclass) then
    alter table public.appointments
      add constraint appointments_no_overlapping_active_slots
      exclude using gist (appointment_window with &&)
      where (status not in ('cancelled','no_show'));
  end if;
end $$;



-- Medication catalogue and prescription reference.
create table if not exists public.medication_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  generic_name text,
  brand_name text,
  strength text,
  dosage_form text,
  route text,
  notes text,
  is_active boolean not null default true,
  created_by uuid not null references public.staff_profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.prescriptions
  add column if not exists medication_catalog_id uuid
  references public.medication_catalog(id) on delete set null;
create index if not exists prescriptions_medication_catalog_id_idx
  on public.prescriptions (medication_catalog_id);

create index if not exists medication_catalog_name_search_idx
  on public.medication_catalog (lower(name));
create index if not exists medication_catalog_generic_name_search_idx
  on public.medication_catalog (lower(generic_name))
  where generic_name is not null;

create unique index if not exists medication_catalog_unique_entry_idx
  on public.medication_catalog (lower(name), coalesce(strength, ''), coalesce(dosage_form, ''));

alter table public.medication_catalog enable row level security;

revoke all on table public.medication_catalog from anon, authenticated, public;
grant select, insert, delete on table public.medication_catalog to authenticated;
grant update (name, generic_name, brand_name, strength, dosage_form, route, notes, is_active)
  on public.medication_catalog to authenticated;

create or replace function private.set_medication_catalog_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$fn$;

drop trigger if exists set_medication_catalog_updated_at on public.medication_catalog;
create trigger set_medication_catalog_updated_at
before update on public.medication_catalog
for each row execute function private.set_medication_catalog_updated_at();

create policy staff_read_medication_catalog
  on public.medication_catalog
  for select to authenticated
  using ((select private.is_active_staff(array['doctor','nurse','records_staff','receptionist','laboratory_staff']::public.staff_role[])));

create policy doctor_insert_medication_catalog
  on public.medication_catalog
  for insert to authenticated
  with check (
    created_by = (select private.current_staff_id())
    and (select private.is_active_staff(array['doctor']::public.staff_role[]))
  );

create policy doctor_update_medication_catalog
  on public.medication_catalog
  for update to authenticated
  using ((select private.is_active_staff(array['doctor']::public.staff_role[])))
  with check ((select private.is_active_staff(array['doctor']::public.staff_role[])));

create policy doctor_delete_medication_catalog
  on public.medication_catalog
  for delete to authenticated
  using ((select private.is_active_staff(array['doctor']::public.staff_role[])));


-- Index the medication catalogue author foreign key.
create index if not exists medication_catalog_created_by_idx on public.medication_catalog (created_by);
