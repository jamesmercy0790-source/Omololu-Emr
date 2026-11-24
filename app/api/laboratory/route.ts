import { NextRequest } from "next/server";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { isPatientFileStorageKey } from "@/lib/server/patient-file-scope";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };
const allowed = new Set(["application/pdf"]);
const maxBytes = 15 * 1024 * 1024;

function extensionFor(_type: string) { return "pdf"; }

function validSignature(type: string, bytes: Uint8Array) {
  return type === "application/pdf" && new TextDecoder().decode(bytes.slice(0,4)) === "%PDF";
}

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","laboratory_staff","nurse","records_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view laboratory records.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  let query = staff.supabase.from("laboratory_results").select("id,patient_id,storage_key,test_name,category,laboratory_name,result_date,status,original_file_name,content_type,file_size_bytes,reviewed_by,reviewed_at,review_status,review_note,notes,created_at").eq("review_status","approved").order("result_date", { ascending: false }).limit(200);
  if (patientId) query = query.eq("patient_id", patientId);
  const { data, error } = await query;
  if (error) return jsonError("Unable to retrieve laboratory records.", 500);
  const results = (data ?? []).flatMap(({ storage_key, ...result }) =>
    typeof result.patient_id === "string" && isPatientFileStorageKey(storage_key, result.patient_id, "laboratory")
      ? [result]
      : [],
  );
  return Response.json({ ok: true, results }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","laboratory_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to upload laboratory results.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const testName = typeof body.test_name === "string" ? body.test_name.trim() : "";
  const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0,180) : "";
  const contentType = typeof body.content_type === "string" ? body.content_type.toLowerCase() : "";
  const size = Number(body.file_size_bytes);
  if (!patientId || testName.length < 2 || !fileName) return jsonError("Patient, test name and file name are required.");
  if (!allowed.has(contentType)) return jsonError("Only PDF laboratory files are accepted.");
  if (!Number.isInteger(size) || size < 1 || size > maxBytes) return jsonError("File size must be between 1 byte and 15 MB.");
  const { data: patient } = await staff.supabase.from("patients").select("id").eq("id", patientId).maybeSingle();
  if (!patient) return jsonError("Patient not found.", 404);

  const bucket = getR2BucketName();
  const key = `patients/${patientId}/laboratory/${crypto.randomUUID()}.${extensionFor(contentType)}`;
  const client = getR2Client();
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: size });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
  return Response.json({ ok: true, upload_url: uploadUrl, storage_key: key, required_headers: { "Content-Type": contentType }, expires_in: 300 }, { headers: noStore });
}

export async function PUT(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","laboratory_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to finalize laboratory uploads.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const key = typeof body.storage_key === "string" ? body.storage_key : "";
  const testName = typeof body.test_name === "string" ? body.test_name.trim() : "";
  const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0,180) : "";
  const contentType = typeof body.content_type === "string" ? body.content_type.toLowerCase() : "";
  const expectedSize = Number(body.file_size_bytes);
  if (!patientId || !key.startsWith(`patients/${patientId}/laboratory/`) || !testName || !fileName || !allowed.has(contentType) || !Number.isInteger(expectedSize) || expectedSize < 1 || expectedSize > maxBytes) return jsonError("Invalid upload confirmation details.");
  const client = getR2Client();
  const bucket = getR2BucketName();
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (!head.ContentLength || head.ContentLength !== expectedSize || head.ContentLength > maxBytes || head.ContentType !== contentType) throw new Error("The uploaded file does not match its declared details.");
    const sample = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-15" }));
    const bytes = sample.Body ? await sample.Body.transformToByteArray() : new Uint8Array();
    if (!validSignature(contentType, bytes)) throw new Error("The uploaded file signature is invalid.");
  } catch {
    await writeAudit({ actorStaffId: staff.staff.id, action: "laboratory.uploaded", entityType: "laboratory_result", patientId, status: "failed", metadata: { file_name: fileName, reason: "Uploaded file could not be verified in private storage" } }).catch(()=>{});
    return jsonError("The file could not be verified in private storage. Please upload it again.", 422);
  }

  const { data, error } = await staff.supabase.from("laboratory_results").insert({
    patient_id: patientId,
    test_name: testName,
    category: typeof body.category === "string" ? body.category.trim() : null,
    laboratory_name: typeof body.laboratory_name === "string" ? body.laboratory_name.trim() : null,
    result_date: typeof body.result_date === "string" && !Number.isNaN(Date.parse(body.result_date)) ? body.result_date : new Date().toISOString().slice(0,10),
    status: "uploaded",
    review_status: staff.staff.role === "doctor" ? "approved" : "pending",
    reviewed_by: staff.staff.role === "doctor" ? staff.staff.id : null,
    reviewed_at: staff.staff.role === "doctor" ? new Date().toISOString() : null,
    storage_key: key,
    original_file_name: fileName,
    content_type: contentType,
    file_size_bytes: expectedSize,
    uploaded_by: staff.staff.id,
    notes: typeof body.notes === "string" ? body.notes.trim() : null,
  }).select("id,patient_id,test_name,category,laboratory_name,result_date,status,original_file_name,content_type,file_size_bytes,created_at").single();

  if (error || !data) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    await writeAudit({ actorStaffId: staff.staff.id, action: "laboratory.uploaded", entityType: "laboratory_result", patientId, status: "failed", metadata: { file_name: fileName, reason: "Database record could not be saved" } }).catch(()=>{});
    return jsonError("The laboratory record could not be saved. The uploaded file has been removed.", 500);
  }
  await writeAudit({ actorStaffId: staff.staff.id, action: "laboratory.uploaded", entityType: "laboratory_result", entityId: data.id, patientId, status: "uploaded", metadata: { review_status: staff.staff.role === "doctor" ? "accepted" : "pending" } });
  return Response.json({ ok: true, result: data }, { status: 201, headers: noStore });
}
