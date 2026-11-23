alter table public.doctor_approval_requests drop constraint if exists doctor_approval_requests_request_type_check;
alter table public.doctor_approval_requests add constraint doctor_approval_requests_request_type_check
check (request_type = any (array[
 'prescription.create','referral.create','appointment.create','appointment.update',
 'patient.create','patient.update','questionnaire.create','medication.create','medication.update'
]));
