import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

const allowedReadRoles = ["doctor", "nurse", "records_staff", "pharmacy_staff"];

export async function GET(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!allowedReadRoles.includes(context.staff.role)) return jsonError("Staff access required.", 403);

  const queryText = request.nextUrl.searchParams.get("q")?.trim();
  let query = context.supabase
    .from("medication_catalog")
    .select("id,name,generic_name,brand_name,strength,dosage_form,route,notes,is_active,created_at")
    .eq("is_active", true)
    .order("name")
    .limit(250);

  if (queryText) {
    const safe = queryText.replace(/[,%()_*]/g, " ").slice(0, 80);
    query = query.or("name.ilike.%"+safe+"%,generic_name.ilike.%"+safe+"%,brand_name.ilike.%"+safe+"%");
  }

  const { data, error } = await query;
  if (error) return jsonError("Unable to load the medication catalogue.", 500);
  return Response.json({ ok: true, medications: data ?? [] }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (context.staff.role !== "doctor") return jsonError("Only doctors can manage the medication catalogue.", 403);

  const body = await request.json().catch(() => null);
  if (!body || typeof body.name !== "string" || body.name.trim().length < 2 || body.name.trim().length > 160) {
    return jsonError("A medication name between 2 and 160 characters is required.");
  }

  const optionalText = (value: unknown, max = 160) =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  if(!isPrimaryDoctor(context)){
    const payload={name:body.name.trim(),generic_name:optionalText(body.generic_name),brand_name:optionalText(body.brand_name),strength:optionalText(body.strength,80),dosage_form:optionalText(body.dosage_form,80),route:optionalText(body.route,80),notes:optionalText(body.notes,2000)};
    const {data:request,error:requestError}=await context.supabase.from("doctor_approval_requests").insert({request_type:"medication.create",payload,requested_by:context.staff.id}).select("id").single();
    if(requestError||!request)return jsonError("Unable to submit this medication for primary approval.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"medication_catalog.submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,status:"pending"});
    return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
  }

  const { data, error } = await context.supabase.from("medication_catalog").insert({
    name: body.name.trim(),
    generic_name: optionalText(body.generic_name),
    brand_name: optionalText(body.brand_name),
    strength: optionalText(body.strength, 80),
    dosage_form: optionalText(body.dosage_form, 80),
    route: optionalText(body.route, 80),
    notes: optionalText(body.notes, 2000),
    created_by: context.staff.id,
  }).select("id,name,generic_name,brand_name,strength,dosage_form,route,notes,is_active,created_at").single();

  if (error || !data) return jsonError(error?.code === "23505" ? "This medication catalogue entry already exists." : "Unable to add this medication.", error?.code === "23505" ? 409 : 500);
  await writeAudit({
    actorStaffId: context.staff.id,
    action: "medication_catalog.created",
    entityType: "medication_catalog",
    entityId: data.id,
    metadata: { name: data.name, strength: data.strength },
  });

  return Response.json({ ok: true, medication: data }, {
    status: 201,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function PATCH(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (context.staff.role !== "doctor") return jsonError("Only the doctor can manage the medication catalogue.", 403);

  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || typeof body.is_active !== "boolean") {
    return jsonError("A medication ID and active status are required.");
  }

  if(!isPrimaryDoctor(context)){
    const {data:request,error:requestError}=await context.supabase.from("doctor_approval_requests").insert({request_type:"medication.update",payload:{id:body.id,is_active:body.is_active},requested_by:context.staff.id}).select("id").single();
    if(requestError||!request)return jsonError("Unable to submit this medication change for primary approval.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"medication_catalog.update_submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,status:"pending"});
    return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const { data, error } = await context.supabase
    .from("medication_catalog")
    .update({ is_active: body.is_active })
    .eq("id", body.id)
    .select("id,name,is_active")
    .maybeSingle();

  if (error || !data) return jsonError("Unable to update this medication.", 500);
  await writeAudit({
    actorStaffId: context.staff.id,
    action: body.is_active ? "medication_catalog.activated" : "medication_catalog.deactivated",
    entityType: "medication_catalog",
    entityId: data.id,
    metadata: { name: data.name },
  });
  return Response.json({ ok: true, medication: data }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
