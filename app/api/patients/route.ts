import { unavailableResponse } from "@/lib/server/readiness";

// Patient reads and writes stay disabled until Supabase Auth, schema and RLS
// are configured. Never replace this with an unprotected mock endpoint.
export async function GET() { return unavailableResponse("Patient records"); }
export async function POST() { return unavailableResponse("Patient registration"); }
