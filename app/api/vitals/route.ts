import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","nurse","records_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view patient measurements.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  if (!patientId) return jsonError("A patient ID is required.");
  const { data, error } = await staff.supabase.from("patient_vitals").select("*")
    .eq("patient_id", patientId).order("measured_at", { ascending: false }).limit(100);
  if (error) return jsonError("Unable to retrieve patient measurements.", 500);
  return Response.json({ ok: true, vitals: data ?? [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","nurse"].includes(staff.staff.role)) return jsonError("Only clinical staff can record vital signs.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  if (!patientId) return jsonError("A patient is required.");
  const numeric = ["height_cm","weight_kg","temperature_c","systolic_bp","diastolic_bp","pulse_bpm","respiratory_rate","oxygen_saturation","blood_glucose"];
  const values: Record<string, number | null> = {};
  for (const key of numeric) {
    const value = body[key];
    if (value === undefined || value === null || value === "") { values[key] = null; continue; }
    const number = Number(value);
    if (!Number.isFinite(number)) return jsonError(`Invalid value for ${key.replaceAll("_"," ")}.`);
    values[key] = number;
  }
  if (values.height_cm && values.weight_kg) values.bmi = Number((values.weight_kg / ((values.height_cm / 100) ** 2)).toFixed(2));
  const { data, error } = await staff.supabase.from("patient_vitals").insert({
    patient_id: patientId,
    encounter_id: typeof body.encounter_id === "string" ? body.encounter_id : null,
    ...values,
    notes: typeof body.notes === "string" ? body.notes.trim() : null,
    recorded_by: staff.staff.id,
  }).select("*").single();
  if (error || !data) return jsonError("Unable to save patient measurements. Check the entered ranges.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "vitals.recorded", entityType: "patient_vitals", entityId: data.id, patientId });
  return Response.json({ ok: true, vitals: data }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
