import { NextRequest } from "next/server";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const maxBytes = 5 * 1024 * 1024;
function detect(bytes: Uint8Array): {type:string;ext:string}|null {
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return {type:"image/png",ext:"png"};
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {type:"image/jpeg",ext:"jpg"};
  if(bytes.length>=12&&new TextDecoder().decode(bytes.slice(0,4))==="RIFF"&&new TextDecoder().decode(bytes.slice(8,12))==="WEBP")return {type:"image/webp",ext:"webp"};
  return null;
}
export async function GET(){
  const staff=await getStaffContext();if(!staff)return jsonError("Authentication required.",401);
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
  if(error)return jsonError("Unable to load hospital logo.",500);
  if(!data?.logo_storage_key)return Response.json({ok:true,url:null},{headers:{"Cache-Control":"no-store"}});
  const url=await getSignedUrl(getR2Client(),new GetObjectCommand({Bucket:getR2BucketName(),Key:data.logo_storage_key}),{expiresIn:900});
  return Response.json({ok:true,url},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:NextRequest){
  const staff=await getStaffContext();if(!staff)return jsonError("Authentication required.",401);
  if(!isPrimaryDoctor(staff))return jsonError("Only the doctor can change hospital branding.",403);
  const form=await request.formData().catch(()=>null);const file=form?.get("logo");
  if(!(file instanceof File))return jsonError("Choose a hospital logo.");
  if(file.size<1||file.size>maxBytes)return jsonError("Choose an image up to 5 MB.");
  const bytes=new Uint8Array(await file.arrayBuffer());const detected=detect(bytes);
  if(!detected)return jsonError("Choose a valid PNG, JPEG or WebP image.");
  const admin=createSupabaseAdminClient(),client=getR2Client(),bucket=getR2BucketName();
  const key="hospital/branding/favicon-"+crypto.randomUUID()+"."+detected.ext;
  try{
    await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:detected.type,ContentLength:bytes.byteLength,CacheControl:"public, max-age=300"}));
    const {data:previous}=await admin.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
    const {error}=await admin.from("hospital_branding").upsert({id:1,logo_storage_key:key,updated_by:staff.staff.id,updated_at:new Date().toISOString()},{onConflict:"id"});
    if(error)throw new Error("Logo metadata could not be saved.");
    try{await writeAudit({actorStaffId:staff.staff.id,action:"hospital.logo_updated",entityType:"hospital_branding",entityId:"1"});}
    catch{await admin.from("hospital_branding").update({logo_storage_key:previous?.logo_storage_key??null}).eq("id",1);await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key})).catch(()=>undefined);return jsonError("The audit record could not be saved; logo change rolled back.",500);}
    if(previous?.logo_storage_key)await client.send(new DeleteObjectCommand({Bucket:bucket,Key:previous.logo_storage_key})).catch(()=>undefined);
    const url=await getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn:900});
    return Response.json({ok:true,url},{headers:{"Cache-Control":"no-store"}});
  }catch{return jsonError("Hospital logo upload failed. Please try again.",500);}
}
