import { getIntegrationReadiness } from "@/lib/server/readiness";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    { ok: true, application: "Omololu Health Desk", ...getIntegrationReadiness() },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
