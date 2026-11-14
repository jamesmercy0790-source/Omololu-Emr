import { getIntegrationReadiness } from "@/lib/server/readiness";

export const dynamic = "force-dynamic";

export async function GET() {
  const integrations = getIntegrationReadiness();
  const criticalReady = integrations.supabaseConfigured && integrations.storageConfigured;
  return Response.json(
    { ok: criticalReady, service: "Omololu Health Desk", integrations },
    { status: criticalReady ? 200 : 503, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
