export function getIntegrationReadiness() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  return {
    supabaseConfigured: Boolean(supabaseUrl && publishableKey && process.env.SUPABASE_SECRET_KEY),
    storageConfigured: Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME),
    emailConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.EMAIL_FROM_ADDRESS),
  };
}

export function unavailableResponse(service: string) {
  return Response.json(
    { ok: false, error: `${service} is temporarily unavailable because its required integration is not configured.`, code: "SERVICE_UNAVAILABLE" },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
