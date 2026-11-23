import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPatientPdf } from "@/lib/server/patient-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request:NextRequest) {
  const staff=await getStaffContext();
  if(!staff)return jsonError("Authentication required.",401);
  if(!["doctor","associate_doctor","records_staff"].includes(staff.staff.role))return jsonError("You do not have permission to export medical records.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body||typeof body.patient_id!=="string")return jsonError("A patient ID is required.");
  try{
    const {bytes,patient}=await createPatientPdf(staff.supabase,body.patient_id);
    await writeAudit({actorStaffId:staff.staff.id,action:"medical_record.exported",entityType:"patient",entityId:patient.id,patientId:patient.id});
    const safeName=patient.full_name.replace(/[^a-z0-9-_]+/gi,"_").replace(/^_+|_+$/g,"")||"patient";
    return new Response(bytes,{status:200,headers:{
      "Content-Type":"application/pdf",
      "Content-Disposition":'attachment; filename="'+safeName+'_medical_record.pdf"',
      "Cache-Control":"no-store, max-age=0",
      "X-Content-Type-Options":"nosniff",
    }});
  }catch(error){
    return jsonError(error instanceof Error?error.message:"Unable to generate the medical record PDF.",500);
  }
}
