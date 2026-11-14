import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getIntegrationReadiness } from "@/lib/server/readiness";

export const dynamic = "force-dynamic";

export async function GET() {
  const configured = getIntegrationReadiness();
  let databaseConnected = false;
  if (configured.supabaseConfigured) {
    try {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("staff_profiles").select("id", { head: true, count: "exact" });
      databaseConnected = !error;
    } catch {
      databaseConnected = false;
    }
  }
  const integrations = {
    supabaseConfigured: databaseConnected,
    storageConfigured: configured.storageConfigured,
    emailConfigured: configured.emailConfigured,
  };
  const criticalReady = integrations.supabaseConfigured && integrations.storageConfigured;
  return Response.json(
    { ok: criticalReady, service: "Omololu Health Desk", integrations },
    { status: criticalReady ? 200 : 503, headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
