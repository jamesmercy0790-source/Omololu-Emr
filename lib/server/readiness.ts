export function getIntegrationReadiness() {
  return {
    mode: "demo" as const,
    supabaseConfigured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    storageConfigured: Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME),
    emailConfigured: Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM_ADDRESS),
  };
}

export function unavailableResponse(service: string) {
  return Response.json(
    { ok: false, mode: "demo", error: `${service} integration is not configured yet.`, code: "INTEGRATION_NOT_CONFIGURED" },
    { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
