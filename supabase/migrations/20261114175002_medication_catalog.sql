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
