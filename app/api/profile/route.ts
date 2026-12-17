import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function PATCH(request:NextRequest) {
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid request body.");
  const updates:Record<string,unknown>={};
  if("full_name" in body){
    const name=typeof body.full_name==="string"?body.full_name.trim():"";
    if(name.length<2||name.length>160)return jsonError("Enter a valid full name.");
    updates.full_name=name;
  }
  if("phone" in body){
    const phone=typeof body.phone==="string"?body.phone.trim():"";
    if(phone.length>40)return jsonError("Phone number is too long.");
    updates.phone=phone||null;
  }
  if("qualifications" in body){
    const value=typeof body.qualifications==="string"?body.qualifications.trim():"";
    if(value.length>500)return jsonError("Qualifications must be 500 characters or fewer.");
    updates.qualifications=value||null;
  }
  if("signature" in body){
    const value=typeof body.signature==="string"?body.signature.trim():"";
    if(value.length>500)return jsonError("Signature must be 500 characters or fewer.");
    updates.signature=value||null;
  }
  if(!Object.keys(updates).length)return jsonError("No profile changes were supplied.");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("staff_profiles").update(updates).eq("id",context.staff.id).eq("auth_user_id",context.user.id).select("id,full_name,email,role,is_active,is_primary_doctor,phone,qualifications,signature").maybeSingle();
  if(error||!data)return jsonError("Unable to update your staff profile.",500);
  await writeAudit({actorStaffId:context.staff.id,action:"staff.profile_updated",entityType:"staff_profile",entityId:context.staff.id,metadata:{fields:Object.keys(updates)}});
  return Response.json({ok:true,profile:data},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
