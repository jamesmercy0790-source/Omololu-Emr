import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, isPrimaryDoctor, jsonError } from "@/lib/server/auth";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(!isPrimaryDoctor(context))return jsonError("Only the doctor can view the audit log.",403);
  const patientId=req.nextUrl.searchParams.get("patient_id");
  let query=context.supabase.from("audit_logs").select("id,actor_staff_id,action,entity_type,entity_id,patient_id,metadata,status,created_at").order("created_at",{ascending:false}).limit(200);
  if(patientId)query=query.eq("patient_id",patientId);
  const {data,error}=await query;
  if(error)return jsonError("Unable to load audit events.",500);
  const events=data??[];
  const actorIds=Array.from(new Set(events.map(event=>event.actor_staff_id).filter((id):id is string=>Boolean(id))));
  const admin=createSupabaseAdminClient();
  const {data:actors}=actorIds.length?await admin.from("staff_profiles").select("id,full_name,email,role,is_primary_doctor").in("id",actorIds):{data:[]};
  const byId=new Map((actors??[]).map(actor=>[actor.id,{...actor,full_name:actor.is_primary_doctor?"Dr. Omololu-Aso":actor.full_name}]));
  return Response.json({ok:true,events:events.map(event=>({...event,actor:event.actor_staff_id?byId.get(event.actor_staff_id)??null:null}))},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
