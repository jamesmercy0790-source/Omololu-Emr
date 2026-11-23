import { NextRequest } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName,getR2Client } from "@/lib/server/r2";
import { getStaffContext,isPrimaryDoctor,jsonError,writeAudit } from "@/lib/server/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const maxBytes=15*1024*1024;
function detect(bytes:Uint8Array,name:string,type:string){
 const ext=name.toLowerCase().split(".").pop();
 if(ext==="pdf"&&type==="application/pdf"&&new TextDecoder().decode(bytes.slice(0,4))==="%PDF")return "application/pdf";
 if(ext==="docx"&&type==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"&&bytes[0]===0x50&&bytes[1]===0x4b)return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
 return null;
}
export async function POST(req:NextRequest){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);if(c.staff.role!=="doctor")return jsonError("Only doctors can upload questionnaires.",403);
 const form=await req.formData().catch(()=>null),file=form?.get("file"),title=String(form?.get("title")||"").trim(),description=String(form?.get("description")||"").trim();
 if(!(file instanceof File))return jsonError("Choose a PDF or Word questionnaire document.");
 if(file.size<1||file.size>maxBytes)return jsonError("Questionnaire files must be no larger than 15 MB.");
 const bytes=new Uint8Array(await file.arrayBuffer()),contentType=detect(bytes,file.name,file.type);
 if(!contentType)return jsonError("Only valid PDF or DOCX questionnaire files are accepted.");
 const safeTitle=(title||file.name.replace(/\.(pdf|docx)$/i,"")).slice(0,160);
 if(safeTitle.length<2)return jsonError("Enter a valid questionnaire title.");
 const key="questionnaires/"+crypto.randomUUID()+"/"+file.name.replace(/[^a-z0-9._-]/gi,"_").slice(0,150);
 try{
  await getR2Client().send(new PutObjectCommand({Bucket:getR2BucketName(),Key:key,Body:bytes,ContentType:contentType,ContentLength:bytes.byteLength}));
  const payload={title:safeTitle,description:description.slice(0,2000)||null,schema:[],storage_key:key,original_file_name:file.name.slice(0,180),content_type:contentType,file_size_bytes:bytes.byteLength,uploaded_by:c.staff.id};
  if(!isPrimaryDoctor(c)){
   const {data:request,error}=await c.supabase.from("doctor_approval_requests").insert({request_type:"questionnaire.create",payload,requested_by:c.staff.id}).select("id").single();
   if(error||!request){await getR2Client().send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:key})).catch(()=>{});return jsonError("Unable to submit this questionnaire file for primary approval.",500);}
   await writeAudit({actorStaffId:c.staff.id,action:"questionnaire.submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,status:"pending",metadata:{title:safeTitle,file_name:file.name}});
   return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const {data,error}=await c.supabase.from("questionnaires").insert({...payload,created_by:c.staff.id}).select("id,title,description,schema,storage_key,original_file_name,content_type,file_size_bytes,is_active,created_at").single();
  if(error||!data){await getR2Client().send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:key})).catch(()=>{});return jsonError("Unable to save the questionnaire file.",500);}
  await writeAudit({actorStaffId:c.staff.id,action:"questionnaire.uploaded",entityType:"questionnaire",entityId:data.id,metadata:{title:safeTitle,file_name:file.name}});
  return Response.json({ok:true,questionnaire:data},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error){await getR2Client().send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:key})).catch(()=>{});return jsonError(error instanceof Error?error.message:"Questionnaire upload failed.",500);}
}
