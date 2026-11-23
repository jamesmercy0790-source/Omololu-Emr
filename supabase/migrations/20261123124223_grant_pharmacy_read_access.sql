drop policy if exists staff_read_medication_catalog on public.medication_catalog;
create policy staff_read_medication_catalog on public.medication_catalog for select to authenticated
using ((select private.is_active_staff(array['doctor'::public.staff_role,'nurse'::public.staff_role,'records_staff'::public.staff_role,'receptionist'::public.staff_role,'laboratory_staff'::public.staff_role,'pharmacy_staff'::public.staff_role])));
drop policy if exists clinical_read_prescriptions on public.prescriptions;
create policy clinical_read_prescriptions on public.prescriptions for select to authenticated
using ((select private.is_active_staff(array['doctor'::public.staff_role,'nurse'::public.staff_role,'records_staff'::public.staff_role,'pharmacy_staff'::public.staff_role])));
grant select on public.medication_catalog,public.prescriptions to authenticated;
