import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { isPatientFileStorageKey } from "@/lib/server/patient-file-scope";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const allowedTypes = new Set(["application/pdf","image/jpeg","image/png"]);
const maxBytes = 15 * 1024 * 1024;

function extension(type: string) { return type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : "jpg"; }
function validSignature(type: string, bytes: Uint8Array) {
  if (type === "application/pdf") return new TextDecoder().decode(bytes.slice(0,4)) === "%PDF";
  if (type === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  return type === "image/jpeg" && bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
}

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","records_staff","laboratory_staff","nurse"].includes(staff.staff.role)) return jsonError("You do not have permission to view patient documents.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  let query = staff.supabase.from("patient_documents").select("id,patient_id,storage_key,document_type,description,metadata,original_file_name,content_type,file_size_bytes,uploaded_by,review_status,review_note,reviewed_at,created_at").eq("review_status","approved").order("created_at",{ascending:false}).limit(200);
  if (patientId) query = query.eq("patient_id",patientId);
  const {data,error}=await query;
  if(error) return jsonError("Unable to retrieve patient documents.",500);
  const documents = (data ?? []).flatMap(({ storage_key, ...document }) =>
    typeof document.patient_id === "string" && isPatientFileStorageKey(storage_key, document.patient_id, "documents")
      ? [document]
      : [],
  );
  return Response.json({ok:true,documents},{headers:{"Cache-Control":"no-store, max-age=0"}});
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.",401);
  if (!["doctor","associate_doctor","records_staff","laboratory_staff","nurse"].includes(staff.staff.role)) return jsonError("You cannot upload patient documents.",403);
  let body:Record<string,unknown>;
  try{body=await request.json();}catch{return jsonError("Invalid request body.");}
  const patientId=typeof body.patient_id==="string"?body.patient_id:"";
  const fileName=typeof body.file_name==="string"?body.file_name.trim().slice(0,180):"";
  const contentType=typeof body.content_type==="string"?body.content_type.toLowerCase():"";
  const size=Number(body.file_size_bytes);
  const documentType=typeof body.document_type==="string"?body.document_type.trim().slice(0,80):"General";
  if(!patientId||!fileName||!documentType) return jsonError("Patient, document category and file name are required.");
  if(!allowedTypes.has(contentType)) return jsonError("Only PDF, PNG and JPEG documents are accepted.");
  if(!Number.isInteger(size)||size<1||size>maxBytes) return jsonError("File size must be between 1 byte and 15 MB.");
  const {data:patient}=await staff.supabase.from("patients").select("id").eq("id",patientId).maybeSingle();
  if(!patient) return jsonError("Patient not found.",404);
  const {getR2BucketName,getR2Client}=await import("@/lib/server/r2");
  const {PutObjectCommand}=await import("@aws-sdk/client-s3");
  const {getSignedUrl}=await import("@aws-sdk/s3-request-presigner");
  const client=getR2Client(), bucket=getR2BucketName();
  const key=`patients/${patientId}/documents/${crypto.randomUUID()}.${extension(contentType)}`;
  const uploadUrl=await getSignedUrl(client,new PutObjectCommand({Bucket:bucket,Key:key,ContentType:contentType,ContentLength:size}),{expiresIn:300});
  return Response.json({ok:true,upload_url:uploadUrl,storage_key:key,required_headers:{"Content-Type":contentType},expires_in:300},{headers:{"Cache-Control":"no-store, max-age=0"}});
}

export async function PUT(request: NextRequest) {
  const staff=await getStaffContext();
  if(!staff) return jsonError("Authentication required.",401);
  if(!["doctor","associate_doctor","records_staff","laboratory_staff","nurse"].includes(staff.staff.role)) return jsonError("You cannot finalize patient documents.",403);
  let body:Record<string,unknown>;
  try{body=await request.json();}catch{return jsonError("Invalid request body.");}
  const patientId=typeof body.patient_id==="string"?body.patient_id:"";
  const key=typeof body.storage_key==="string"?body.storage_key:"";
  const fileName=typeof body.file_name==="string"?body.file_name.trim().slice(0,180):"";
  const contentType=typeof body.content_type==="string"?body.content_type.toLowerCase():"";
  const size=Number(body.file_size_bytes);
  if(!patientId||!key.startsWith(`patients/${patientId}/documents/`)||!fileName||!allowedTypes.has(contentType)||!Number.isInteger(size)||size<1||size>maxBytes) return jsonError("Invalid document confirmation details.");
  const {getR2BucketName,getR2Client}=await import("@/lib/server/r2");
  const {HeadObjectCommand,GetObjectCommand,DeleteObjectCommand}=await import("@aws-sdk/client-s3");
  const client=getR2Client(),bucket=getR2BucketName();
  try{
    const head=await client.send(new HeadObjectCommand({Bucket:bucket,Key:key}));
    if(head.ContentLength!==size||head.ContentType!==contentType||!head.ContentLength||head.ContentLength>maxBytes) throw new Error("File details mismatch");
    const sample=await client.send(new GetObjectCommand({Bucket:bucket,Key:key,Range:"bytes=0-15"}));
    const bytes=sample.Body?await sample.Body.transformToByteArray():new Uint8Array();
    if(!validSignature(contentType,bytes)) throw new Error("Invalid file signature");
  }catch{await writeAudit({actorStaffId:staff.staff.id,action:"document.uploaded",entityType:"patient_document",patientId,status:"failed",metadata:{file_name:fileName,reason:"File verification failed"}}).catch(()=>{});return jsonError("The file could not be verified in private storage. Upload it again.",422);}
  const {data,error}=await staff.supabase.from("patient_documents").insert({
    patient_id:patientId,document_type:typeof body.document_type==="string"?body.document_type.trim().slice(0,80):"General",
    description:typeof body.description==="string"?body.description.trim():null,storage_key:key,original_file_name:fileName,
    content_type:contentType,file_size_bytes:size,uploaded_by:staff.staff.id,
    review_status:staff.staff.role==="doctor"?"approved":"pending",
    reviewed_by:staff.staff.role==="doctor"?staff.staff.id:null,
    reviewed_at:staff.staff.role==="doctor"?new Date().toISOString():null
  }).select("id,patient_id,document_type,description,original_file_name,content_type,file_size_bytes,created_at").single();
  if(error||!data){
    await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key}));
    await writeAudit({actorStaffId:staff.staff.id,action:"document.uploaded",entityType:"patient_document",patientId,status:"failed",metadata:{file_name:fileName,reason:"Database record could not be saved"}}).catch(()=>{});
    return jsonError("The document record could not be saved. The uploaded file has been removed.",500);
  }
  await writeAudit({actorStaffId:staff.staff.id,action:"document.uploaded",entityType:"patient_document",entityId:data.id,patientId,status:"uploaded",metadata:{review_status:staff.staff.role==="doctor"?"accepted":"pending"}});
  return Response.json({ok:true,document:data},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
}

export async function DELETE(request:NextRequest){
  const staff=await getStaffContext();
  if(!staff)return jsonError("Authentication required.",401);
  if(staff.staff.role!=="doctor"||!staff.staff.is_primary_doctor)return jsonError("Only the primary doctor can delete patient documents.",403);
  const id=request.nextUrl.searchParams.get("id")||"";
  if(!id)return jsonError("A document ID is required.");
  const admin=createSupabaseAdminClient();
  const {data:record,error:readError}=await admin.from("patient_documents").select("id,patient_id,storage_key,original_file_name").eq("id",id).maybeSingle();
  if(readError||!record)return jsonError("Patient document not found.",404);
  if(!isPatientFileStorageKey(record.storage_key,record.patient_id,"documents"))return jsonError("File ownership could not be verified.",404);
  const {error:deleteError}=await admin.from("patient_documents").delete().eq("id",id);
  if(deleteError)return jsonError("The document record could not be deleted.",500);
  const {DeleteObjectCommand}=await import("@aws-sdk/client-s3");
  const r2=await import("@/lib/server/r2");
  try{await r2.getR2Client().send(new DeleteObjectCommand({Bucket:r2.getR2BucketName(),Key:record.storage_key}));}
  catch{return jsonError("The document was removed from the patient record, but its private storage copy could not be removed. Contact the administrator.",500);}
  await writeAudit({actorStaffId:staff.staff.id,action:"document.deleted",entityType:"patient_document",entityId:id,patientId:record.patient_id,metadata:{file_name:record.original_file_name}});
  return Response.json({ok:true},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
