alter table public.staff_profiles
  add column if not exists invitation_accepted_at timestamptz;

update public.staff_profiles
set invitation_accepted_at = coalesce(updated_at, created_at, now())
where is_active = true
  and invitation_accepted_at is null;
