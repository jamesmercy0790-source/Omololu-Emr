revoke update on public.patients, public.appointments, public.encounters, public.patient_allergies, public.patient_conditions, public.prescriptions, public.laboratory_results, public.family_history, public.questionnaires, public.note_templates from authenticated;

grant update (full_name,date_of_birth,gender,phone,email,address,occupation,marital_status,blood_group,genotype,insurance_provider,insurance_number,emergency_contact_name,emergency_contact_relationship,emergency_contact_phone,notes,status) on public.patients to authenticated;
grant update (scheduled_at,duration_minutes,reason,status,notes,assigned_to) on public.appointments to authenticated;
grant update (chief_complaint,history_of_present_illness,review_of_systems,examination_notes,assessment,diagnosis,treatment_plan,follow_up_date,status,signed_at,signed_by) on public.encounters to authenticated;
grant update (status,reviewed_by,reviewed_at,notes) on public.laboratory_results to authenticated;

-- The following tables currently expose no update workflow to the browser.
-- Keep them insert/read-only until an audited update endpoint is introduced.
