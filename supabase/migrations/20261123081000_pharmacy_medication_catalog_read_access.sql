drop policy if exists pharmacy_read_medication_catalog on public.medication_catalog;
create policy pharmacy_read_medication_catalog on public.medication_catalog
for select to authenticated using (
  exists(select 1 from public.staff_profiles sp where sp.auth_user_id=(select auth.uid()) and sp.is_active=true and sp.role::text='pharmacy_staff')
);
grant select on public.medication_catalog to authenticated;
