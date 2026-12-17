import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function PATCH(request:NextRequest,context:{params:Promise<{id:string}>}) {
  const staff=await getStaffContext();
  if(!staff)return jsonError("Authentication required.",401);
  if(staff.staff.role!=="doctor"||!staff.staff.is_primary_doctor)return jsonError("Only the primary doctor can amend diagnoses.",403);
  const {id}=await context.params;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid request body.");
  const {data:existing,error:lookupError}=await staff.supabase.from("encounter_diagnoses").select("*").eq("id",id).maybeSingle();
  if(lookupError||!existing)return jsonError("Diagnosis not found.",404);
  const updates:Record<string,unknown>={};
  if(typeof body.diagnosis_name==="string"){
    const name=body.diagnosis_name.trim();
    if(name.length<2||name.length>240)return jsonError("Enter a valid diagnosis name.");
    updates.diagnosis_name=name;
  }
  if("code" in body)updates.code=typeof body.code==="string"?body.code.trim()||null:null;
  if("notes" in body)updates.notes=typeof body.notes==="string"?body.notes.trim()||null:null;
  if(!Object.keys(updates).length)return jsonError("No diagnosis changes were supplied.");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("encounter_diagnoses").update(updates).eq("id",id).select("*").maybeSingle();
  if(error||!data)return jsonError("Unable to amend diagnosis.",500);
  await writeAudit({actorStaffId:staff.staff.id,action:"diagnosis.amended",entityType:"encounter_diagnosis",entityId:id,patientId:existing.patient_id,metadata:{before:{diagnosis_name:existing.diagnosis_name,code:existing.code,notes:existing.notes},after:updates}});
  return Response.json({ok:true,diagnosis:data},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
