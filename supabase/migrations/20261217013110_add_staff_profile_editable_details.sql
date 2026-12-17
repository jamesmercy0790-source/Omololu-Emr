alter table public.staff_profiles
  add column if not exists phone text,
  add column if not exists qualifications text,
  add column if not exists signature text;

comment on column public.staff_profiles.phone is 'Staff member contact phone number.';
comment on column public.staff_profiles.qualifications is 'Professional qualifications displayed on the staff profile.';
comment on column public.staff_profiles.signature is 'Staff member signature text used on clinical documents.';
