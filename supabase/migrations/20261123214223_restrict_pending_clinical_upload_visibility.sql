drop policy if exists authorized_read_labs on public.laboratory_results;
drop policy if exists staff_read_labs on public.laboratory_results;
create policy approved_or_owned_labs_read on public.laboratory_results
for select to authenticated
using (
  (select private.is_active_staff(array['doctor','associate_doctor','laboratory_staff','records_staff','nurse']::public.staff_role[]))
  and (
    review_status = 'approved'
    or uploaded_by = (select private.current_staff_id())
    or exists (
      select 1 from public.staff_profiles sp
      where sp.auth_user_id = (select auth.uid())
        and sp.is_active = true
        and sp.is_primary_doctor = true
    )
  )
);

drop policy if exists authorized_read_documents on public.patient_documents;
create policy approved_or_owned_documents_read on public.patient_documents
for select to authenticated
using (
  (select private.is_active_staff(array['doctor','associate_doctor','records_staff','laboratory_staff','nurse']::public.staff_role[]))
  and (
    review_status = 'approved'
    or uploaded_by = (select private.current_staff_id())
    or exists (
      select 1 from public.staff_profiles sp
      where sp.auth_user_id = (select auth.uid())
        and sp.is_active = true
        and sp.is_primary_doctor = true
    )
  )
);
