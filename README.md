# Omololu Health Desk

Private Electronic Medical Records workspace for Omololu Hospital.

## Stack
- Next.js App Router + TypeScript
- Supabase (planned: authentication, PostgreSQL, row-level security)
- Cloudflare R2 (planned: private medical document and laboratory file storage)
- Vercel (hosting)

## Current development stage
The first UI prototype uses clearly identified demonstration data only. No real patient information should be entered. External integrations are intentionally not connected yet.

## Local development
```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Planned environment variables
Copy `.env.example` to `.env.local` when integrations are ready. Never commit real secrets.

## Security principles
- No public self-registration.
- Doctor creates and manages staff accounts.
- Server-side role checks for every privileged operation.
- Supabase Row Level Security on every exposed table.
- Private R2 buckets and short-lived signed download URLs.
- Audit trail for record access, exports, sharing and staff changes.
- Demo data only until the database and authorization policies are configured.
