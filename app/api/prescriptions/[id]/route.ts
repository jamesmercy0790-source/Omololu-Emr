import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createPrescriptionPdf } from "@/lib/server/prescription-pdf";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);
 if(!["doctor","records_staff","nurse","pharmacy_staff"].includes(c.staff.role))return jsonError("You cannot export prescriptions.",403);
 const {id}=await context.params;
 try{
  const database=c.staff.role==="pharmacy_staff"?createSupabaseAdminClient():c.supabase;
  const {bytes,patient}=await createPrescriptionPdf(database,id);
  await writeAudit({actorStaffId:c.staff.id,action:"prescription.exported",entityType:"prescription",entityId:id,patientId:patient.id});
  const name=patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")||"patient";
  return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+name+"_prescription.pdf"+'"',"Cache-Control":"no-store, max-age=0","X-Content-Type-Options":"nosniff"}});
 }catch(e){return jsonError(e instanceof Error?e.message:"Unable to export prescription.",500);}
}
