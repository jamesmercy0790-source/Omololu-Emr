drop policy if exists clinical_read_encounters on public.encounters;
create policy clinical_read_encounters on public.encounters for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_encounters on public.encounters;
create policy clinicians_create_encounters on public.encounters for insert to authenticated with check(clinician_id=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));
drop policy if exists clinicians_update_encounters on public.encounters;
create policy clinicians_update_encounters on public.encounters for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_vitals on public.patient_vitals;
create policy clinical_read_vitals on public.patient_vitals for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_create_vitals on public.patient_vitals;
create policy clinicians_create_vitals on public.patient_vitals for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_allergies on public.patient_allergies;
create policy clinical_read_allergies on public.patient_allergies for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_allergies on public.patient_allergies;
create policy clinicians_manage_allergies on public.patient_allergies for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_conditions on public.patient_conditions;
create policy clinical_read_conditions on public.patient_conditions for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_conditions on public.patient_conditions;
create policy clinicians_manage_conditions on public.patient_conditions for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));

drop policy if exists clinical_read_family_history on public.family_history;
create policy clinical_read_family_history on public.family_history for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_manage_family_history on public.family_history;
create policy clinicians_manage_family_history on public.family_history for all to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));

drop policy if exists staff_read_questionnaires on public.questionnaires;
create policy staff_read_questionnaires on public.questionnaires for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse']::public.staff_role[])));
drop policy if exists staff_read_diagnosis_catalog on public.diagnosis_catalog;
create policy staff_read_diagnosis_catalog on public.diagnosis_catalog for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
drop policy if exists clinicians_read_encounter_diagnoses on public.encounter_diagnoses;
create policy clinicians_read_encounter_diagnoses on public.encounter_diagnoses for select to authenticated using((select private.is_active_staff(array['doctor','associate_doctor','nurse','records_staff']::public.staff_role[])));
