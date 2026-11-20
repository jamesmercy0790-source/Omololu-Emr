import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
export const dynamic="force-dynamic";
export async function PATCH(req:NextRequest,context:{params:Promise<{id:string}>}){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);
 if(c.staff.role!=="doctor")return jsonError("Only the doctor can review laboratory results.",403);
 const {id}=await context.params;const b=await req.json().catch(()=>null);
 if(!b||!["uploaded","reviewed","pending","requested"].includes(b.status))return jsonError("A valid laboratory status is required.");
 const updates:Record<string,unknown>={status:b.status,reviewed_by:b.status==="reviewed"?c.staff.id:null,reviewed_at:b.status==="reviewed"?new Date().toISOString():null};
 if(typeof b.notes==="string")updates.notes=b.notes.trim();
 const {data,error}=await c.supabase.from("laboratory_results").update(updates).eq("id",id).select("id,patient_id,test_name,status,notes,reviewed_at").maybeSingle();
 if(error||!data)return jsonError("Unable to update laboratory result.",500);
 await writeAudit({actorStaffId:c.staff.id,action:"laboratory.reviewed",entityType:"laboratory_result",entityId:id,patientId:data.patient_id,status:b.status==="reviewed"?"accepted":b.status});
 return Response.json({ok:true,result:data},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
