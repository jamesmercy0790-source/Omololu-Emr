# Omololu Health Desk — Production setup

This project is the private staff-facing EMR. It uses the dedicated Supabase project `qifrtvhccpzcnvaigupa`; do not point it at the separate patient-booking database.

## Required Vercel environment variables

### Already configured

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` — server-only; never prefix with `NEXT_PUBLIC_`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `R2_ENDPOINT`

### First doctor account — one-time

Add `INITIAL_DOCTOR_SETUP_TOKEN` as a Vercel Production **Secret**. Use a random value of at least 32 characters. Do not commit it or expose it in browser code.

1. Open `https://emr.omololuhospital.com/setup`.
2. Enter the primary doctor's name, email and a strong password (at least 12 characters), plus the setup token.
3. The endpoint creates the first Supabase Auth user and the primary-doctor staff profile only when the staff table is empty.
4. After the doctor account is created, remove `INITIAL_DOCTOR_SETUP_TOKEN` from Vercel and redeploy. The setup endpoint is also blocked by the existing staff-profile count.

The initial account is created with email confirmed because it is provisioned by the one-time server-side admin endpoint. The doctor must use an email address they control.

## Supabase Auth configuration

In the dedicated EMR Supabase project:

- Set the Site URL to `https://emr.omololuhospital.com`.
- Add `https://emr.omololuhospital.com/**` and `https://emr.omololuhospital.com/login` to allowed redirect URLs.
- Configure a real SMTP provider under Authentication email/SMTP settings before using staff invitations or password-reset emails.
- Do not enable public staff self-registration. Staff accounts are created by the doctor only.

## Email delivery from the EMR

Add these Vercel Production variables after obtaining the SMTP details from the mailbox provider:

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD` — Secret
- `EMAIL_FROM_ADDRESS`

The medical-record email endpoint only allows sending to the email address stored on that patient's profile. It attaches a generated PDF and records the action in the audit log. Do not send patient records to an unverified or unrelated recipient.

## Cloudflare R2 bucket CORS

The bucket must remain private. Configure bucket CORS so the browser can send a short-lived, signed upload directly to R2.

Use this policy in the `omololu-health-desk-files` bucket:

```json
[
  {
    "AllowedOrigins": ["https://emr.omololuhospital.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

The EMR accepts PDF, PNG and JPEG files up to 15 MB. The server verifies the uploaded object size, MIME type and file signature before saving its metadata. File objects are stored under patient-specific keys. Reads use short-lived signed URLs; do not make the bucket public.

## Database and security

- Versioned migrations live in `supabase/migrations/`.
- `supabase/schema.sql` is a snapshot of the applied migrations.
- RLS is enabled on every public table.
- The public/anonymous role has no access to patient tables.
- Staff role checks use server-side staff profiles, not user-editable Auth metadata.
- Only the doctor can invite/deactivate staff and sign consultations.
- Clinical author IDs, patient ownership, file keys and encounter signatures are protected by column-level grants and server-side checks.
- Audit events are written using the server-only Supabase secret key.
- Never expose `SUPABASE_SECRET_KEY`, R2 credentials, SMTP credentials or the first-run setup token in client code.

## Operational notes

- No demo patient or appointment records are seeded.
- The EMR should not be considered ready for real patient data until the first doctor account is provisioned, SMTP is configured, R2 CORS is applied, and the live sign-in, patient registration, clinical workflow, private upload/download and PDF/email flows are tested.
