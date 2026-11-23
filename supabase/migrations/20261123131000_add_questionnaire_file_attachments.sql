alter table public.questionnaires
  add column if not exists storage_key text,
  add column if not exists original_file_name text,
  add column if not exists content_type text,
  add column if not exists file_size_bytes bigint,
  add column if not exists uploaded_by uuid references public.staff_profiles(id) on delete set null;

comment on column public.questionnaires.storage_key is 'Private R2 object key for an uploaded questionnaire document.';
