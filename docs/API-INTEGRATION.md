# API integration plan

The current application is a frontend prototype. All visible sample patients and activity are fictitious demonstration data.

## Services to connect
1. Supabase Auth — invite-only staff accounts, sessions, MFA and doctor-managed access.
2. Supabase PostgreSQL — patient/family records, appointments, encounters, prescriptions, laboratory metadata and audit events.
3. Cloudflare R2 — private file storage for lab reports and patient documents. Store only object keys in PostgreSQL.
4. Email provider — send generated PDF attachments after server-side authorization and recipient confirmation.

## API boundaries already scaffolded
- `GET /api/health` — reports whether integrations are configured; never returns secrets.
- `GET|POST /api/patients` — intentionally unavailable until Supabase authentication and RLS are implemented.
- `GET|POST /api/laboratory` — intentionally unavailable until authenticated upload, validation and private R2 storage are implemented.
- `GET|POST|DELETE /api/staff` — intentionally unavailable until doctor-only server-side account administration is implemented.

## Non-negotiable security requirements
- Never expose Supabase service-role credentials, R2 credentials or email API keys in browser code.
- Do not use user-editable metadata for authorization.
- Every clinical table must have reviewed RLS policies.
- Staff creation/deletion must be performed on the server with doctor role verification.
- Staff deletion must revoke sessions where supported and create an audit event.
- All R2 objects remain private; use short-lived signed URLs only after checking patient-level authorization.
- Validate upload size, MIME type and file signature; generate storage keys server-side.
- PDF export and email attachment generation must run server-side after checking staff permissions.
- Do not log medical record content, access tokens, passwords or secrets.
- No public patient registration endpoint.

## Family card numbers
Store the base family card number once in `family_groups`. Each family member gets a separate patient row with a unique suffix (a, b, c, ...), a unique full card number, a relationship label (father, mother, son, daughter, child, guardian or other), and independent clinical records. Individual patients keep their own physical card number without a family suffix. Do not use the shared family number as a patient identifier by itself.

## Before production
- Create a dedicated Supabase project for the EMR.
- Review and apply `supabase/schema.sql` as a versioned migration.
- Test RLS with doctor, records staff, laboratory staff, receptionist, nurse, inactive staff and unauthenticated sessions.
- Configure private R2 bucket CORS, backups and retention.
- Configure email delivery, PDF generation and attachment size limits.
- Add MFA, rate limits, security headers, monitoring, backups and recovery tests.
- Replace the prototype profile with real Supabase session handling.
- Remove all demonstration data before loading any real patient information.
