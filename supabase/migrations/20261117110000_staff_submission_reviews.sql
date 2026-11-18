alter table public.laboratory_results
  add column if not exists review_status text not null default 'approved',
  add column if not exists reviewed_by uuid references public.staff_profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

alter table public.patient_documents
  add column if not exists review_status text not null default 'approved',
  add column if not exists reviewed_by uuid references public.staff_profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

alter table public.laboratory_results
  drop constraint if exists laboratory_results_review_status_check;
alter table public.laboratory_results
  add constraint laboratory_results_review_status_check
  check (review_status in ('pending','approved','rejected'));

alter table public.patient_documents
  drop constraint if exists patient_documents_review_status_check;
alter table public.patient_documents
  add constraint patient_documents_review_status_check
  check (review_status in ('pending','approved','rejected'));

create index if not exists laboratory_results_review_queue_idx
  on public.laboratory_results (review_status, created_at desc);
create index if not exists patient_documents_review_queue_idx
  on public.patient_documents (review_status, created_at desc);
