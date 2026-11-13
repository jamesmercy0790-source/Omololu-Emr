import { unavailableResponse } from "@/lib/server/readiness";

// Prescription writes will require doctor authorization and an audit event.
export async function GET() { return unavailableResponse("Prescriptions"); }
export async function POST() { return unavailableResponse("Prescription creation"); }
