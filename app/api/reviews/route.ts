import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the doctor can review staff submissions.", 403);
  const admin = createSupabaseAdminClient();
  const [labs, docs, encounters] = await Promise.all([
    admin.from("laboratory_results").select("id,patient_id,test_name,original_file_name,created_at,uploaded_by,review_status,patients(full_name,card_number)").eq("review_status","pending").order("created_at",{ascending:false}).limit(100),
    admin.from("patient_documents").select("id,patient_id,document_type,description,original_file_name,created_at,uploaded_by,review_status,patients(full_name,card_number)").eq("review_status","pending").order("created_at",{ascending:false}).limit(100),
    admin.from("encounters").select("id,patient_id,chief_complaint,diagnosis,encounter_date,clinician_id,patients(full_name,card_number)").eq("status","draft").neq("clinician_id",context.staff.id).order("encounter_date",{ascending:false}).limit(100),
  ]);
  if (labs.error || docs.error || encounters.error) return jsonError("Unable to load the doctor review queue.",500);
  return Response.json({ok:true,laboratory:labs.data??[],documents:docs.data??[],encounters:encounters.data??[]},{headers:noStore});
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the primary doctor can review staff submissions.", 403);
  const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
  const kind = body?.kind === "laboratory" ? "laboratory_results" : body?.kind === "document" ? "patient_documents" : null;
  const id = typeof body?.id === "string" ? body.id : "";
  const decision = body?.decision === "approved" ? "approved" : body?.decision === "rejected" ? "rejected" : null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0,1000) : "";
  if (!kind || !id || !decision) return jsonError("Select a submission and a valid review decision.");
  if (decision === "rejected" && note.length < 3) return jsonError("Add a short reason before returning a submission.");
  const admin = createSupabaseAdminClient();
  const {data,error} = await admin.from(kind).update({
    review_status: decision,
    reviewed_by: context.staff.id,
    reviewed_at: new Date().toISOString(),
    review_note: note || null,
  }).eq("id",id).eq("review_status","pending").select("id,patient_id").maybeSingle();
  if (error || !data) return jsonError("This submission is no longer pending or could not be updated. Refresh the review queue.",409);
  await writeAudit({actorStaffId:context.staff.id,action:kind==="laboratory_results"?"laboratory.reviewed":"document.reviewed",entityType:kind==="laboratory_results"?"laboratory_result":"patient_document",entityId:id,patientId:data.patient_id,status:decision==="approved"?"accepted":"rejected",metadata:{decision,note}});
  return Response.json({ok:true,decision},{headers:noStore});
}
