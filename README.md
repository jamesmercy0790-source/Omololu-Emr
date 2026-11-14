# Omololu Health Desk

Private, staff-only electronic medical records workspace for Omololu Hospital.

## Technology

- Next.js App Router and TypeScript
- Supabase Auth and PostgreSQL with Row Level Security
- Cloudflare R2 for private patient documents and laboratory files
- Vercel hosting with a manually controlled production release workflow

## Implemented clinical areas

- Patient registration, physical card numbers, family-linked patient records and demographic details
- Patient overview, allergies, active conditions, insurance and emergency contacts
- Appointment scheduling with daily and weekly views, rescheduling, check-in and overlap protection
- Clinical encounters, consultation notes, diagnosis records, vitals and measurement history
- Questionnaire library and patient questionnaire responses
- Doctor-managed medication catalogue, linked prescriptions and printable prescription PDFs
- Patient-specific laboratory reports and documents stored in private object storage
- Family history, patient timeline, medical-record PDFs and audit history
- Doctor-managed staff accounts and role-based server-side access checks

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

Use non-production test credentials for local development. Never commit real credentials, patient information, or private files.

## Production configuration

See [docs/PRODUCTION-SETUP.md](docs/PRODUCTION-SETUP.md) for the required Supabase, Cloudflare R2, SMTP, doctor provisioning and security configuration.

The dedicated EMR database is Supabase project `qifrtvhccpzcnvaigupa`. Do not connect this application to the separate patient-booking database.

## Release process

Git-triggered Vercel deployments are intentionally disabled. Changes are committed to GitHub in batches, checked with TypeScript, ESLint and a production build, then released through the manually triggered workflow:

`.github/workflows/deploy-vercel-prebuilt.yml`

The workflow stages a production deployment, runs its health check, and only then promotes it to the production domain.

## Patient-data safety

Do not enter real patient information until the primary doctor account, staff permissions, database access, private file uploads/downloads, email delivery, backups and end-to-end clinical workflows have been verified in production.
