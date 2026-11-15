alter table public.staff_profiles
  add column if not exists profile_photo_key text;

comment on column public.staff_profiles.profile_photo_key is
  'Private Cloudflare R2 object key for the staff profile photo; never a public URL.';
