drop policy if exists lab_upload_results on public.laboratory_results;
create policy lab_upload_results on public.laboratory_results for insert to authenticated
 with check(uploaded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','laboratory_staff']::public.staff_role[])));
drop policy if exists medication_catalog_read on public.medication_catalog;
create policy medication_catalog_read on public.medication_catalog for select to authenticated
 using((select private.is_active_staff(array['doctor','associate_doctor','pharmacy_staff','nurse','records_staff']::public.staff_role[])));
