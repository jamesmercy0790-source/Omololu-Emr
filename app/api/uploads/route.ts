import { NextRequest } from "next/server";
import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutBucketCorsCommand, PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const allowed = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maxBytes = 15 * 1024 * 1024;
const noStore = { "Cache-Control": "no-store, max-age=0" };

function extension(type: string) {
  return type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : "jpg";
}
function validSignature(type: string, bytes: Uint8Array) {
  if (type === "application/pdf") return new TextDecoder().decode(bytes.slice(0, 4)) === "%PDF";
  if (type === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  return type === "image/jpeg" && bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
}
function permitted(kind: string, role: string) {
  return kind === "document"
    ? ["doctor","associate_doctor","records_staff","laboratory_staff","nurse"].includes(role)
    : kind === "laboratory" && ["doctor","associate_doctor","laboratory_staff"].includes(role);
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid upload request."); }
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!permitted(kind, staff.staff.role)) return jsonError("You do not have permission to upload this file.", 403);
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0,180) : "";
  const contentType = typeof body.content_type === "string" ? body.content_type.toLowerCase() : "";
  const size = Number(body.file_size_bytes);
  const testName = typeof body.test_name === "string" ? body.test_name.trim().slice(0,160) : "";
  if (!patientId || !fileName || !allowed.has(contentType) || !Number.isInteger(size) || size < 1 || size > maxBytes) {
    return jsonError("Patient, valid file name and a supported file up to 15 MB are required.");
  }
  if(kind==="laboratory"&&(contentType!=="application/pdf"||!fileName.toLowerCase().endsWith(".pdf")))return jsonError("Laboratory results must be PDF files only.");
  if (kind === "laboratory" && testName.length < 2) return jsonError("Enter the laboratory test name.");
  const { data: patient } = await staff.supabase.from("patients").select("id").eq("id", patientId).maybeSingle();
  if (!patient) return jsonError("Patient not found.", 404);

  const bucket = getR2BucketName();
  const client = getR2Client();
  const key = `patients/${patientId}/${kind === "laboratory" ? "laboratory" : "documents"}/${crypto.randomUUID()}.${extension(contentType)}`;
  try {
    await client.send(new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: { CORSRules: [{
        AllowedOrigins: ["https://emr.omololuhospital.com"],
        AllowedMethods: ["PUT", "GET", "HEAD"],
        AllowedHeaders: ["*"],
        ExposeHeaders: ["ETag"],
        MaxAgeSeconds: 3600,
      }] },
    })).catch(() => undefined);
    const uploadUrl = await getSignedUrl(client, new PutObjectCommand({
      Bucket: bucket, Key: key, ContentType: contentType, ContentLength: size,
    }), { expiresIn: 300 });
    return Response.json({
      ok: true, upload_url: uploadUrl, storage_key: key,
      required_headers: { "Content-Type": contentType }, expires_in: 300,
    }, { headers: noStore });
  } catch {
    return jsonError("Private storage could not prepare the upload. Verify the R2 credentials and bucket configuration.", 502);
  }
}

export async function PUT(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid upload confirmation."); }
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!permitted(kind, staff.staff.role)) return jsonError("You do not have permission to finalize this upload.", 403);
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const key = typeof body.storage_key === "string" ? body.storage_key : "";
  const prefix = `patients/${patientId}/${kind === "laboratory" ? "laboratory" : "documents"}/`;
  const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0,180) : "";
  const contentType = typeof body.content_type === "string" ? body.content_type.toLowerCase() : "";
  const size = Number(body.file_size_bytes);
  const testName = typeof body.test_name === "string" ? body.test_name.trim().slice(0,160) : "";
  if (!patientId || !key.startsWith(prefix) || !fileName || !allowed.has(contentType) || !Number.isInteger(size) || size < 1 || size > maxBytes) {
    return jsonError("Invalid upload confirmation details.");
  }
  if(kind==="laboratory"&&(contentType!=="application/pdf"||!fileName.toLowerCase().endsWith(".pdf")))return jsonError("Laboratory results must be PDF files only.");
  if (kind === "laboratory" && testName.length < 2) return jsonError("Enter the laboratory test name.");
  const client = getR2Client();
  const bucket = getR2BucketName();
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (head.ContentLength !== size || head.ContentType !== contentType || !head.ContentLength || head.ContentLength > maxBytes) throw new Error("File details mismatch");
    const sample = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-15" }));
    const bytes = sample.Body ? await sample.Body.transformToByteArray() : new Uint8Array();
    if (!validSignature(contentType, bytes)) throw new Error("Invalid file signature");
  } catch {
    return jsonError("The file could not be verified in private storage. Upload it again.", 422);
  }
  const common = {
    patient_id: patientId, storage_key: key, original_file_name: fileName,
    content_type: contentType, file_size_bytes: size, uploaded_by: staff.staff.id,
  };
  const insert = kind === "laboratory"
    ? await staff.supabase.from("laboratory_results").insert({
        ...common, test_name: testName,
        category: typeof body.category === "string" ? body.category.trim().slice(0,80) || null : null,
        laboratory_name: typeof body.laboratory_name === "string" ? body.laboratory_name.trim().slice(0,160) || null : null,
        result_date: typeof body.result_date === "string" && !Number.isNaN(Date.parse(body.result_date)) ? body.result_date : new Date().toISOString().slice(0,10),
        status: "uploaded",
        review_status: staff.staff.is_primary_doctor ? "approved" : "pending",
        reviewed_by: staff.staff.is_primary_doctor ? staff.staff.id : null,
        reviewed_at: staff.staff.is_primary_doctor ? new Date().toISOString() : null,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0,2000) || null : null,
      }).select("id,patient_id,test_name,category,laboratory_name,result_date,status,review_status,original_file_name,content_type,file_size_bytes,created_at").single()
    : await staff.supabase.from("patient_documents").insert({
        ...common,
        document_type: typeof body.document_type === "string" ? body.document_type.trim().slice(0,80) || "General" : "General",
        description: typeof body.description === "string" ? body.description.trim().slice(0,2000) || null : null,
        review_status: staff.staff.role === "doctor" ? "approved" : "pending",
        reviewed_by: staff.staff.role === "doctor" ? staff.staff.id : null,
        reviewed_at: staff.staff.role === "doctor" ? new Date().toISOString() : null,
      }).select("id,patient_id,document_type,description,review_status,original_file_name,content_type,file_size_bytes,created_at").single();

  if (insert.error || !insert.data) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    return jsonError("The uploaded file could not be linked to the patient record.", 500);
  }
  try {
    await writeAudit({
      actorStaffId: staff.staff.id,
      action: kind === "laboratory" ? "laboratory.uploaded" : "document.uploaded",
      entityType: kind === "laboratory" ? "laboratory_result" : "patient_document",
      entityId: insert.data.id, patientId,
      metadata: { file_size_bytes: size, content_type: contentType },
    });
  } catch {
    const admin = createSupabaseAdminClient();
    if (kind === "laboratory") await admin.from("laboratory_results").delete().eq("id", insert.data.id);
    else await admin.from("patient_documents").delete().eq("id", insert.data.id);
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    return jsonError("The audit record could not be saved, so the upload was rolled back.", 500);
  }
  return Response.json(kind === "laboratory" ? { ok: true, result: insert.data } : { ok: true, document: insert.data }, {
    status: 201, headers: noStore,
  });
}
