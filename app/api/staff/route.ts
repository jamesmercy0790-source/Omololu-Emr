import { unavailableResponse } from "@/lib/server/readiness";

// Staff provisioning/deletion must be doctor-only and use server-side Supabase
// Admin APIs. Never expose the service-role key to browser code.
export async function GET() { return unavailableResponse("Staff management"); }
export async function POST() { return unavailableResponse("Staff account creation"); }
export async function DELETE() { return unavailableResponse("Staff account deletion"); }
