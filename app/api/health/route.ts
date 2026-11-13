export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    { ok: true, service: "Omololu Health Desk" },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
