import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if(!["doctor","records_staff","receptionist","nurse","laboratory_staff"].includes(context.staff.role))return jsonError("You do not have permission to view patient records.",403);
  const search = request.nextUrl.searchParams.get("q")?.trim();
  const limit = Math.min(Math.max(Number(request.nextUrl.searchParams.get("limit") || 100), 1), 200);
  let query = context.supabase.from("patients")
    .select("id,card_number,category,family_group_id,family_suffix,family_relationship,full_name,date_of_birth,gender,phone,email,address,occupation,marital_status,blood_group,genotype,insurance_provider,insurance_number,emergency_contact_name,emergency_contact_relationship,emergency_contact_phone,status,created_at,updated_at")
    .order("created_at", { ascending: false }).limit(limit);
  if (search) {
    const safe = search.replace(/[,%()]/g, " ").trim();
    if (safe) query = query.or(`full_name.ilike.%${safe}%,card_number.ilike.%${safe}%,phone.ilike.%${safe}%`);
  }
  const { data, error } = await query;
  if (error) return jsonError("Unable to retrieve patient records.", 500);
  return Response.json({ ok: true, patients: data ?? [] }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!["doctor", "records_staff", "receptionist"].includes(context.staff.role)) return jsonError("You do not have permission to register patients.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }

  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const cardNumber = typeof body.card_number === "string" ? body.card_number.trim() : "";
  const category = body.category === "family" ? "family" : "individual";
  if (fullName.length < 2 || fullName.length > 160) return jsonError("Enter a valid patient name.");
  if (!cardNumber || cardNumber.length > 40) return jsonError("Enter a valid patient card number.");
  if (body.date_of_birth && (typeof body.date_of_birth !== "string" || Number.isNaN(Date.parse(body.date_of_birth)))) return jsonError("Enter a valid date of birth.");

  let familyGroupId: string | null = null;
  if (category === "family") {
    const base = typeof body.family_base_card_number === "string" ? body.family_base_card_number.trim() : "";
    const suffix = typeof body.family_suffix === "string" ? body.family_suffix.trim().toLowerCase() : "";
    const relationship = typeof body.family_relationship === "string" ? body.family_relationship.trim().toLowerCase() : "";
    if (!base || !/^[a-z]$/.test(suffix) || !["father","mother","son","daughter","child","guardian","other"].includes(relationship)) return jsonError("Family patients require a base card number, one-letter suffix and relationship.");
    if (cardNumber.toLowerCase() !== `${base}${suffix}`.toLowerCase()) return jsonError("The family member card number must be the base card number followed by the selected suffix.");
    const { data: existing } = await context.supabase.from("family_groups").select("id").eq("base_card_number", base).maybeSingle();
    if (existing) familyGroupId = existing.id;
    else {
      const { data: group, error: groupError } = await context.supabase.from("family_groups")
        .insert({ base_card_number: base, family_name: fullName, created_by: context.staff.id }).select("id").single();
      if (groupError || !group) return jsonError("Unable to create the family card group. Check that the base card number is unique.", 409);
      familyGroupId = group.id;
    }
  }

  const patientInput = {
    card_number: cardNumber, category, family_group_id: familyGroupId,
    family_suffix: category === "family" ? String(body.family_suffix).trim().toLowerCase() : null,
    family_relationship: category === "family" ? String(body.family_relationship).trim().toLowerCase() : null,
    full_name: fullName,
    date_of_birth: typeof body.date_of_birth === "string" && body.date_of_birth ? body.date_of_birth : null,
    gender: typeof body.gender === "string" ? body.gender.trim() : null,
    phone: typeof body.phone === "string" ? body.phone.trim() : null,
    email: typeof body.email === "string" ? body.email.trim().toLowerCase() : null,
    address: typeof body.address === "string" ? body.address.trim() : null,
    occupation: typeof body.occupation === "string" ? body.occupation.trim() : null,
    marital_status: typeof body.marital_status === "string" ? body.marital_status.trim() : null,
    blood_group: typeof body.blood_group === "string" ? body.blood_group.trim() : null,
    genotype: typeof body.genotype === "string" ? body.genotype.trim() : null,
    insurance_provider: typeof body.insurance_provider === "string" ? body.insurance_provider.trim() : null,
    insurance_number: typeof body.insurance_number === "string" ? body.insurance_number.trim() : null,
    emergency_contact_name: typeof body.emergency_contact_name === "string" ? body.emergency_contact_name.trim() : null,
    emergency_contact_relationship: typeof body.emergency_contact_relationship === "string" ? body.emergency_contact_relationship.trim() : null,
    emergency_contact_phone: typeof body.emergency_contact_phone === "string" ? body.emergency_contact_phone.trim() : null,
    notes: typeof body.notes === "string" ? body.notes.trim() : null,
    created_by: context.staff.id,
  };
  const { data: patient, error } = await context.supabase.from("patients").insert(patientInput).select("*").single();
  if (error || !patient) return jsonError(error?.code === "23505" ? "That patient card number already exists." : "Patient registration failed. Please check the details and try again.", error?.code === "23505" ? 409 : 500);
  try {
    await writeAudit({ actorStaffId: context.staff.id, action: "patient.created", entityType: "patient", entityId: patient.id, patientId: patient.id, metadata: { category } });
  } catch {
    return jsonError("The patient was saved, but the audit record failed. Contact the system administrator before continuing.", 500);
  }
  return Response.json({ ok: true, patient }, { status: 201, headers: noStore });
}
