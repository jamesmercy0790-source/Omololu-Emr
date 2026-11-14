import { NextRequest } from "next/server";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError } from "@/lib/server/auth";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.record_id !== "string" || !["laboratory","document"].includes(String(body.kind))) return jsonError("A valid file record is required.");
  const table = body.kind === "laboratory" ? "laboratory_results" : "patient_documents";
  const { data: record, error } = await staff.supabase.from(table).select("id,patient_id,storage_key,original_file_name,content_type").eq("id", body.record_id).maybeSingle();
  if (error || !record) return jsonError("File record not found or access denied.", 404);
  const command = new GetObjectCommand({ Bucket: getR2BucketName(), Key: record.storage_key });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn: 60 });
  return Response.json({ ok: true, url, file_name: record.original_file_name, content_type: record.content_type, expires_in: 60 }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
