import { NextRequest } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError } from "@/lib/server/auth";
import { isPatientFileStorageKey } from "@/lib/server/patient-file-scope";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  const { id } = await context.params;
  const kind = request.nextUrl.searchParams.get("kind");
  if (kind !== "laboratory" && kind !== "document") return jsonError("A valid file category is required.");
  const table = kind === "laboratory" ? "laboratory_results" : "patient_documents";
  const { data: record, error } = await staff.supabase.from(table)
    .select("id,patient_id,storage_key,original_file_name,content_type,review_status,uploaded_by")
    .eq("id", id).maybeSingle();
  if (error || !record) return jsonError("File record not found or access denied.", 404);
  const category = kind === "laboratory" ? "laboratory" : "documents";
  if (typeof record.patient_id !== "string" || !isPatientFileStorageKey(record.storage_key, record.patient_id, category)) return jsonError("File ownership could not be verified.", 404);
  if(record.review_status!=="approved"&&!staff.staff.is_primary_doctor&&record.uploaded_by!==staff.staff.id) return jsonError("This file is not available in the patient record until the doctor approves it.",403);
  const download = request.nextUrl.searchParams.get("download") === "1";
  const safeName = String(record.original_file_name || "patient-document").replace(/[\\r\\n"]/g, "_");
  const command = new GetObjectCommand({ Bucket: getR2BucketName(), Key: record.storage_key, ...(download ? { ResponseContentDisposition: `attachment; filename="${safeName}"` } : { ResponseContentDisposition: `inline; filename="${safeName}"` }) });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn: 60 });
  return Response.json({ ok: true, url, file_name: record.original_file_name, content_type: record.content_type, expires_in: 60 }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
