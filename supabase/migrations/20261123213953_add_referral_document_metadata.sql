alter table public.patient_documents
  add column if not exists metadata jsonb not null default '{}'::jsonb;

comment on column public.patient_documents.metadata is
  'Structured metadata for generated clinical documents, including editable referral letter content.';
