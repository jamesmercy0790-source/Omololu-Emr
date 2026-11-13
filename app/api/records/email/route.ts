import { unavailableResponse } from "@/lib/server/readiness";

// Email delivery must verify staff authorization, recipient confirmation and
// the patient's record access before attaching a server-generated PDF.
export async function POST() { return unavailableResponse("Medical record email delivery"); }
