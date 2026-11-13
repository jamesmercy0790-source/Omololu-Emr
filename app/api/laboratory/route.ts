import { unavailableResponse } from "@/lib/server/readiness";

// Uploads require authenticated patient access, validation, private R2 storage
// and an audit event before this endpoint is enabled.
export async function GET() { return unavailableResponse("Laboratory records"); }
export async function POST() { return unavailableResponse("Laboratory upload"); }
