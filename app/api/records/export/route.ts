import { unavailableResponse } from "@/lib/server/readiness";

// PDF generation must verify the staff session and patient access server-side.
// The generated file must not be cached or exposed through a public object URL.
export async function POST() { return unavailableResponse("Medical record PDF export"); }
