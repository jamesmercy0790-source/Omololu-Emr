import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(){
  const admin=createSupabaseAdminClient();
  const {data}=await admin.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
  if(data?.logo_storage_key){
    try{
      const object=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:data.logo_storage_key}));
      if(object.Body){
        const bytes=await object.Body.transformToByteArray();
        return new Response(bytes,{headers:{"Content-Type":object.ContentType||"image/png","Cache-Control":"public, max-age=300, stale-while-revalidate=86400","X-Content-Type-Options":"nosniff"}});
      }
    }catch{}
  }
  return new Response(null,{status:404});
}
