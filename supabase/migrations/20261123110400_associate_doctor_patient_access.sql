drop policy if exists staff_read_appointments on public.appointments;
create policy staff_read_appointments on public.appointments for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','records_staff','receptionist','nurse']::public.staff_role[])));
drop policy if exists authorized_read_documents on public.patient_documents;
create policy authorized_read_documents on public.patient_documents for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));
drop policy if exists authorized_upload_documents on public.patient_documents;
create policy authorized_upload_documents on public.patient_documents for insert to authenticated with check(uploaded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','records_staff','laboratory_staff','nurse']::public.staff_role[])));
