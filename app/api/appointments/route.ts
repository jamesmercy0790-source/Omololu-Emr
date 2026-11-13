import { unavailableResponse } from "@/lib/server/readiness";

// Appointment data will be connected to Supabase with active-staff authorization.
export async function GET() { return unavailableResponse("Appointments"); }
export async function POST() { return unavailableResponse("Appointment creation"); }
