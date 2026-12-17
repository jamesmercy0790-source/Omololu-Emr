import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPrescriptionPdf } from "@/lib/server/prescription-pdf";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);
 if(!["doctor","associate_doctor","records_staff","nurse"].includes(c.staff.role))return jsonError("You cannot export prescriptions.",403);
 const {id}=await context.params;
 try{
  const {bytes,patient}=await createPrescriptionPdf(c.supabase,id);
  await writeAudit({actorStaffId:c.staff.id,action:"prescription.exported",entityType:"prescription",entityId:id,patientId:patient.id});
  const name=patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")||"patient";
  return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+name+"_prescription.pdf"+'"',"Cache-Control":"no-store, max-age=0","X-Content-Type-Options":"nosniff"}});
 }catch(e){return jsonError(e instanceof Error?e.message:"Unable to export prescription.",500);}
}


export async function PATCH(request:Request,context:{params:Promise<{id:string}>}) {
  const c=await getStaffContext();
  if(!c)return jsonError("Authentication required.",401);
  if(c.staff.role!=="doctor"||!c.staff.is_primary_doctor)return jsonError("Only the primary doctor can edit issued prescriptions.",403);
  const {id}=await context.params;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid request body.");
  const {data:existing,error:lookupError}=await c.supabase.from("prescriptions").select("*").eq("id",id).maybeSingle();
  if(lookupError||!existing)return jsonError("Prescription not found.",404);
  const updates:Record<string,unknown>={};
  for(const key of ["medication_name","dosage","route","frequency","duration","quantity","instructions"]){
    if(key in body)updates[key]=typeof body[key]==="string"?String(body[key]).trim():null;
  }
  if(typeof updates.medication_name==="string"&&updates.medication_name.length<2)return jsonError("Enter a valid medication name.");
  if("refills" in body){const refills=Number(body.refills);if(!Number.isInteger(refills)||refills<0||refills>20)return jsonError("Refills must be between 0 and 20.");updates.refills=refills;}
  if(!Object.keys(updates).length)return jsonError("No prescription changes were supplied.");
  const {data,error}=await c.supabase.from("prescriptions").update(updates).eq("id",id).select("*").maybeSingle();
  if(error||!data)return jsonError("Unable to update prescription.",500);
  await writeAudit({actorStaffId:c.staff.id,action:"prescription.updated",entityType:"prescription",entityId:id,patientId:existing.patient_id,metadata:{before:{medication_name:existing.medication_name,dosage:existing.dosage,route:existing.route,frequency:existing.frequency,duration:existing.duration,quantity:existing.quantity,refills:existing.refills,instructions:existing.instructions},after:updates}});
  return Response.json({ok:true,prescription:data},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
