create index if not exists appointments_assigned_to_idx on public.appointments(assigned_to);
create index if not exists appointments_created_by_idx on public.appointments(created_by);
create index if not exists audit_logs_actor_idx on public.audit_logs(actor_staff_id);
create index if not exists audit_logs_patient_idx on public.audit_logs(patient_id);
create index if not exists encounter_diagnoses_created_by_idx on public.encounter_diagnoses(created_by);
create index if not exists encounter_diagnoses_diagnosis_idx on public.encounter_diagnoses(diagnosis_id);
create index if not exists encounter_diagnoses_encounter_idx on public.encounter_diagnoses(encounter_id);
create index if not exists encounter_diagnoses_patient_idx on public.encounter_diagnoses(patient_id);
create index if not exists encounters_appointment_idx on public.encounters(appointment_id);
create index if not exists encounters_clinician_idx on public.encounters(clinician_id);
create index if not exists encounters_signed_by_idx on public.encounters(signed_by);
create index if not exists family_groups_created_by_idx on public.family_groups(created_by);
create index if not exists family_history_patient_idx on public.family_history(patient_id);
create index if not exists family_history_recorded_by_idx on public.family_history(recorded_by);
create index if not exists laboratory_results_encounter_idx on public.laboratory_results(encounter_id);
create index if not exists laboratory_results_reviewed_by_idx on public.laboratory_results(reviewed_by);
create index if not exists laboratory_results_uploaded_by_idx on public.laboratory_results(uploaded_by);
create index if not exists note_templates_created_by_idx on public.note_templates(created_by);
create index if not exists patient_allergies_patient_idx on public.patient_allergies(patient_id);
create index if not exists patient_allergies_recorded_by_idx on public.patient_allergies(recorded_by);
create index if not exists patient_conditions_patient_idx on public.patient_conditions(patient_id);
create index if not exists patient_conditions_recorded_by_idx on public.patient_conditions(recorded_by);
create index if not exists patient_documents_patient_idx on public.patient_documents(patient_id);
create index if not exists patient_documents_uploaded_by_idx on public.patient_documents(uploaded_by);
create index if not exists patient_vitals_encounter_idx on public.patient_vitals(encounter_id);
create index if not exists patient_vitals_recorded_by_idx on public.patient_vitals(recorded_by);
create index if not exists patients_created_by_idx on public.patients(created_by);
create index if not exists prescriptions_encounter_idx on public.prescriptions(encounter_id);
create index if not exists prescriptions_prescribed_by_idx on public.prescriptions(prescribed_by);
create index if not exists questionnaire_responses_completed_by_idx on public.questionnaire_responses(completed_by);
create index if not exists questionnaire_responses_encounter_idx on public.questionnaire_responses(encounter_id);
create index if not exists questionnaire_responses_patient_idx on public.questionnaire_responses(patient_id);
create index if not exists questionnaire_responses_questionnaire_idx on public.questionnaire_responses(questionnaire_id);
create index if not exists questionnaires_created_by_idx on public.questionnaires(created_by);
create index if not exists staff_profiles_created_by_idx on public.staff_profiles(created_by);

-- Replace FOR ALL policies with operation-specific policies to avoid accidental SELECT overlap.
drop policy if exists clinicians_manage_allergies on public.patient_allergies;
create policy clinicians_insert_allergies on public.patient_allergies for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_allergies on public.patient_allergies for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_allergies on public.patient_allergies for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists clinicians_manage_conditions on public.patient_conditions;
create policy clinicians_insert_conditions on public.patient_conditions for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_conditions on public.patient_conditions for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_conditions on public.patient_conditions for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists clinicians_manage_family_history on public.family_history;
create policy clinicians_insert_family_history on public.family_history for insert to authenticated with check(recorded_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_update_family_history on public.family_history for update to authenticated using((select private.is_active_staff(array['doctor','nurse']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor','nurse']::public.staff_role[])));
create policy clinicians_delete_family_history on public.family_history for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists doctor_manage_questionnaires on public.questionnaires;
create policy doctor_insert_questionnaires on public.questionnaires for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_update_questionnaires on public.questionnaires for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_delete_questionnaires on public.questionnaires for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));

drop policy if exists doctor_manage_note_templates on public.note_templates;
create policy doctor_insert_note_templates on public.note_templates for insert to authenticated with check(created_by=(select private.current_staff_id()) and (select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_update_note_templates on public.note_templates for update to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[]))) with check((select private.is_active_staff(array['doctor']::public.staff_role[])));
create policy doctor_delete_note_templates on public.note_templates for delete to authenticated using((select private.is_active_staff(array['doctor']::public.staff_role[])));
