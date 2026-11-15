import { NextRequest } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const allowed = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maxBytes = 15 * 1024 * 1024;

function extension(type: string) {
  return type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : "jpg";
}
function validSignature(type: string, bytes: Uint8Array) {
  if (type === "application/pdf") return new TextDecoder().decode(bytes.slice(0, 4)) === "%PDF";
  if (type === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  return type === "image/jpeg" && bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Invalid multipart upload.", 400);
  const kind = String(form.get("kind") || "");
  const patientId = String(form.get("patient_id") || "");
  const file = form.get("file");
  if (kind !== "document" && kind !== "laboratory") return jsonError("Invalid upload category.");
  const allowedRoles = kind === "document"
    ? ["doctor","records_staff","laboratory_staff","nurse"]
    : ["doctor","laboratory_staff"];
  if (!allowedRoles.includes(staff.staff.role)) return jsonError("You do not have permission to upload this file.", 403);
  if (!(file instanceof File) || !patientId) return jsonError("Patient and file are required.");
  if (!allowed.has(file.type) || file.size < 1 || file.size > maxBytes) return jsonError("Only PDF, PNG and JPEG files up to 15 MB are accepted.");
  const { data: patient } = await staff.supabase.from("patients").select("id").eq("id", patientId).maybeSingle();
  if (!patient) return jsonError("Patient not found.", 404);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!validSignature(file.type, bytes)) return jsonError("The file content does not match its declared type.");
  const bucket = getR2BucketName();
  const client = getR2Client();
  const key = `patients/${patientId}/${kind === "laboratory" ? "laboratory" : "documents"}/${crypto.randomUUID()}.${extension(file.type)}`;
  try {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: file.type, ContentLength: bytes.byteLength }));
  } catch {
    return jsonError("Private file storage could not accept the upload. Check the storage credentials and bucket configuration.", 502);
  }

  const common = {
    patient_id: patientId,
    storage_key: key,
    original_file_name: file.name.slice(0, 180),
    content_type: file.type,
    file_size_bytes: bytes.byteLength,
    uploaded_by: staff.staff.id,
  };
  const insert = kind === "laboratory"
    ? await staff.supabase.from("laboratory_results").insert({
        ...common,
        test_name: String(form.get("test_name") || "").trim().slice(0, 160),
        category: String(form.get("category") || "").trim() || null,
        laboratory_name: String(form.get("laboratory_name") || "").trim() || null,
        result_date: String(form.get("result_date") || new Date().toISOString().slice(0,10)),
        status: "uploaded",
        notes: String(form.get("notes") || "").trim() || null,
      }).select("id,patient_id,test_name,category,laboratory_name,result_date,status,original_file_name,content_type,file_size_bytes,created_at").single()
    : await staff.supabase.from("patient_documents").insert({
        ...common,
        document_type: String(form.get("document_type") || "General").trim().slice(0, 80),
        description: String(form.get("description") || "").trim() || null,
      }).select("id,patient_id,document_type,description,original_file_name,content_type,file_size_bytes,created_at").single();

  if (insert.error || !insert.data) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    return jsonError("The uploaded file could not be linked to the patient record.", 500);
  }
  try {
    await writeAudit({
      actorStaffId: staff.staff.id,
      action: kind === "laboratory" ? "laboratory.uploaded" : "document.uploaded",
      entityType: kind === "laboratory" ? "laboratory_result" : "patient_document",
      entityId: insert.data.id,
      patientId,
      metadata: { file_size_bytes: bytes.byteLength, content_type: file.type },
    });
  } catch {
    if (kind === "laboratory") await staff.supabase.from("laboratory_results").delete().eq("id", insert.data.id);
    else await staff.supabase.from("patient_documents").delete().eq("id", insert.data.id);
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    return jsonError("The audit record could not be saved, so the upload was rolled back.", 500);
  }
  return Response.json(kind === "laboratory" ? { ok: true, result: insert.data } : { ok: true, document: insert.data }, {
    status: 201,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
