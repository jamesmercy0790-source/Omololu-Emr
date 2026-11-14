# API and backend status

The EMR frontend now uses authenticated Next.js route handlers backed by the dedicated Supabase project and private Cloudflare R2 object storage.

## Implemented API areas

- `/api/me`, `/api/overview`, `/api/health` — active staff identity, dashboard counts and integration health.
- `/api/patients`, `/api/patients/[id]` — patient search, registration and demographic updates.
- `/api/appointments`, `/api/appointments/[id]` — scheduling, rescheduling and status changes.
- `/api/encounters`, `/api/encounters/[id]` — clinical consultation drafts and doctor-only signing.
- `/api/vitals`, `/api/allergies`, `/api/conditions`, `/api/diagnoses`, `/api/family-history` — clinical observations and problem history.
- `/api/prescriptions`, `/api/prescriptions/[id]` — medication records and branded prescription PDF.
- `/api/laboratory`, `/api/laboratory/[id]`, `/api/documents`, `/api/files/[id]` — private R2 uploads, server-side verification and short-lived signed reads.
- `/api/questionnaires`, `/api/questionnaire-responses`, `/api/note-templates` — reusable assessments and consultation templates.
- `/api/records/export`, `/api/records/email` — confidential patient PDF export and SMTP email delivery.
- `/api/staff`, `/api/audit`, `/api/setup/doctor` — doctor-managed staff access, audit history and one-time first-doctor provisioning.

## Authentication and authorization

- Browser sessions use Supabase Auth with the publishable key.
- Server routes validate the signed-in user and active `staff_profiles` record.
- Supabase RLS is enabled on all public tables. The service secret is used only by server-side administrative operations.
- No public staff sign-up or client-side role assignment is allowed.
- Signed consultations are locked; the signature endpoint is restricted to the doctor role.
- File records are patient-bound and private. The API does not return public bucket URLs.

## Production prerequisites

See [PRODUCTION-SETUP.md](./PRODUCTION-SETUP.md) for the first-doctor setup token, Supabase Auth SMTP, Cloudflare R2 CORS and transactional SMTP configuration.

The backend code and database migrations are deployed, but the live environment must still be provisioned and tested with the primary doctor account and the required SMTP/CORS settings before real patient data is entered.
