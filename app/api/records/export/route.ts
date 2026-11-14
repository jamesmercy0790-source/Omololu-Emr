import { unavailableResponse } from "@/lib/server/readiness";

// PDF generation will be enabled after the clinical summary renderer is added.
// Do not return patient content from an unauthenticated export endpoint.
export async function POST() { return unavailableResponse("Medical record PDF export"); }
