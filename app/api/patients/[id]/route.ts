import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  const { id } = await context.params;
  const { data, error } = await staff.supabase.from("patients").select("*").eq("id", id).maybeSingle();
  if (error || !data) return jsonError("Patient not found.", 404);
  return Response.json({ ok: true, patient: data }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","records_staff","receptionist"].includes(staff.staff.role)) return jsonError("You do not have permission to update patient demographics.", 403);
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  if ("card_number" in body && staff.staff.role !== "doctor") return jsonError("Patient card number changes must be approved by the doctor.", 403);
  const allowed = ["full_name","card_number","date_of_birth","gender","phone","email","address","occupation","marital_status","blood_group","genotype","insurance_provider","insurance_number","emergency_contact_name","emergency_contact_relationship","emergency_contact_phone","notes","status"];
  const updates: Record<string, unknown> = {};
  for (const key of allowed) if (key in body) updates[key] = body[key];
  if (typeof updates.full_name === "string") updates.full_name = updates.full_name.trim();
  if (typeof updates.card_number === "string") {
    updates.card_number = updates.card_number.trim();
    if (String(updates.card_number).length < 2 || String(updates.card_number).length > 40) return jsonError("Enter a valid patient card number.");
    const { data: duplicate } = await staff.supabase.from("patients").select("id").eq("card_number", updates.card_number).neq("id", id).maybeSingle();
    if (duplicate) return jsonError("That patient card number is already in use.", 409);
  }
  if (typeof updates.email === "string") updates.email = updates.email.trim().toLowerCase();
  if (typeof updates.date_of_birth === "string" && Number.isNaN(Date.parse(updates.date_of_birth))) return jsonError("Invalid date of birth.");
  if (!Object.keys(updates).length) return jsonError("No valid patient changes were supplied.");
  const database = "card_number" in updates ? createSupabaseAdminClient() : staff.supabase;
  const { data, error } = await database.from("patients").update(updates).eq("id", id).select("*").maybeSingle();
  if (error || !data) return jsonError("Patient was not found or could not be updated.", 404);
  await writeAudit({ actorStaffId: staff.staff.id, action: "patient.updated", entityType: "patient", entityId: id, patientId: id, metadata: { fields: Object.keys(updates) } });
  return Response.json({ ok: true, patient: data }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
