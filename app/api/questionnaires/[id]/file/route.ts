import { NextRequest } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName,getR2Client } from "@/lib/server/r2";
import { getStaffContext,jsonError } from "@/lib/server/auth";
export const dynamic="force-dynamic";
export async function GET(_req:NextRequest,context:{params:Promise<{id:string}>}){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);if(!["doctor","nurse"].includes(c.staff.role))return jsonError("You cannot access questionnaire files.",403);
 const {id}=await context.params;
 const {data,error}=await c.supabase.from("questionnaires").select("storage_key,original_file_name,content_type").eq("id",id).eq("is_active",true).maybeSingle();
 if(error||!data?.storage_key)return jsonError("Questionnaire file not found.",404);
 const name=String(data.original_file_name||"questionnaire").replace(/[\\r\\n"]/g,"_");
 const url=await getSignedUrl(getR2Client(),new GetObjectCommand({Bucket:getR2BucketName(),Key:data.storage_key,ResponseContentDisposition:'attachment; filename="'+name+'"'}),{expiresIn:60});
 return Response.json({ok:true,url,file_name:name,content_type:data.content_type},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
