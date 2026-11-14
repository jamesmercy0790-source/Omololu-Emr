import { unavailableResponse } from "@/lib/server/readiness";

// Email delivery requires a configured transactional email provider and PDF renderer.
export async function POST() { return unavailableResponse("Medical record email delivery"); }
