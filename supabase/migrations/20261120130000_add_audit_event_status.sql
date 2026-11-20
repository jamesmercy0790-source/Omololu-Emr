alter table public.audit_logs
  add column if not exists status text not null default 'successful';

comment on column public.audit_logs.status is
  'Outcome/state of the audited event, e.g. successful, failed, uploaded, accepted, rejected, cancelled, confirmed, in_progress, pending.';
