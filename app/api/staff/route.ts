import { NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the doctor can manage staff accounts.", 403);
  const { data, error } = await context.supabase
    .from("staff_profiles")
    .select("id,full_name,email,role,is_active,is_primary_doctor,created_at,deleted_at,invitation_accepted_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  if (error) return jsonError("Unable to retrieve staff records.", 500);
  return Response.json({ ok: true, staff: (data ?? []).map(profile => ({...profile,full_name:profile.is_primary_doctor?"Dr. Omololu-Aso":profile.full_name})) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the primary doctor can invite staff.", 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = typeof body.role === "string" ? body.role : "records_staff";
  if (fullName.length < 2 || fullName.length > 120) return jsonError("Enter a valid staff name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonError("Enter a valid staff email address.");
  if (!["records_staff","laboratory_staff","receptionist","nurse","doctor","pharmacy_staff"].includes(role)) return jsonError("The selected staff role is not permitted.");

  const admin = createSupabaseAdminClient();
  const appBaseUrl = "https://emr.omololuhospital.com";
  const redirectTo = appBaseUrl + "/auth/callback?next=%2Finvite%2Faccept";
  const { data: generatedInvite, error: inviteError } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { data: { full_name: fullName }, redirectTo },
  });
  const invitation = { user: generatedInvite?.user ?? null };
  if (inviteError || !invitation.user || !generatedInvite?.properties?.action_link) {
    if (inviteError?.message?.toLowerCase().includes("already")) {
      const { data: existingProfile } = await admin.from("staff_profiles")
        .select("id,full_name,email,role,is_active,is_primary_doctor,created_at,invitation_accepted_at,deleted_at")
        .eq("email", email).maybeSingle();
      if (!existingProfile || existingProfile.deleted_at || (!existingProfile.is_active && existingProfile.invitation_accepted_at)) {
        return jsonError("This email already has an account, but it is not eligible for an invitation resend. Contact the hospital administrator.", 409);
      }
      const { data: generated, error: linkError } = await admin.auth.admin.generateLink({
        type: "magiclink",
        email,
        options: { redirectTo },
      });
      const hashedToken = generated?.properties?.hashed_token;
      const actionLink = hashedToken
        ? new URL("/auth/callback", appBaseUrl)
        : null;
      if (actionLink) {
        actionLink.searchParams.set("token_hash", hashedToken!);
        actionLink.searchParams.set("type", "magiclink");
        actionLink.searchParams.set("next", "/invite/accept");
      }
      const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM_ADDRESS } = process.env;
      if (linkError || !actionLink || !SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM_ADDRESS) {
        return jsonError("The staff account already exists, but a fresh invitation link could not be generated or emailed. Check the hospital email settings.", 502);
      }
      const port = Number(SMTP_PORT);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return jsonError("The configured SMTP port is invalid.", 503);
      const transporter = nodemailer.createTransport({
        host: SMTP_HOST, port, secure: port === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
        tls: { minVersion: "TLSv1.2" },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      });
      await transporter.sendMail({
        from: EMAIL_FROM_ADDRESS,
        to: email,
        subject: "Your Omololu Health Desk staff invitation",
        text: "A fresh secure link has been generated for your Omololu Hospital staff account. Open this link to complete your invitation and set your password:\n\n" + actionLink + "\n\nIf you did not expect this invitation, contact the hospital.",
      });
      await writeAudit({
        actorStaffId: context.staff.id,
        action: "staff.invitation_resent",
        status: "sent",
        entityType: "staff_profile",
        entityId: existingProfile.id,
        metadata: { role: existingProfile.role },
      });
      return Response.json({ ok: true, staff: existingProfile, resent: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    return jsonError("The invitation could not be sent. Check Supabase Auth email delivery settings.", 502);
  }

  const inviteTokenHash = generatedInvite.properties.hashed_token;
  const actionLink = new URL("/auth/callback", appBaseUrl);
  actionLink.searchParams.set("token_hash", inviteTokenHash);
  actionLink.searchParams.set("type", "invite");
  actionLink.searchParams.set("next", "/invite/accept");
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM_ADDRESS } = process.env;
  const port = Number(SMTP_PORT);
  if (!SMTP_HOST || !Number.isInteger(port) || port < 1 || port > 65535 || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM_ADDRESS) {
    await admin.auth.admin.deleteUser(invitation.user.id);
    return jsonError("The staff invitation email service is not configured correctly. Contact the administrator.", 503);
  }
  try {
    const transporter = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
    await transporter.sendMail({
      from: EMAIL_FROM_ADDRESS,
      to: email,
      subject: "Your Omololu Hospital staff invitation",
      text: "Hello " + fullName + ",\n\nThe doctor has invited you to Omololu Health Desk. Use the secure link below to accept the invitation and create your password:\n\n" + actionLink + "\n\nThis link is personal and should not be shared. If you did not expect this invitation, contact the hospital.",
      html: "<p>Hello " + fullName.replace(/[&<>\"]/g, "") + ",</p><p>The doctor has invited you to Omololu Health Desk.</p><p><a href=\"" + actionLink + "\" style=\"display:inline-block;padding:12px 20px;background:#174e7a;color:#fff;text-decoration:none;border-radius:6px\">Accept invitation and set password</a></p><p>If the button does not open, copy this link into your browser:</p><p>" + actionLink + "</p><p>This link is personal and should not be shared.</p>",
    });
  } catch {
    await admin.auth.admin.deleteUser(invitation.user.id);
    return jsonError("The invitation email could not be delivered. Check SMTP settings and try again.", 502);
  }

  const { data: profile, error: profileError } = await admin.from("staff_profiles").insert({
    auth_user_id: invitation.user.id,
    full_name: fullName,
    email,
    role,
    is_active: false,
    invitation_accepted_at: null,
    is_primary_doctor: false,
    created_by: context.staff.id,
  }).select("id,full_name,email,role,is_active,is_primary_doctor,created_at").single();

  if (profileError || !profile) {
    await admin.auth.admin.deleteUser(invitation.user.id);
    return jsonError("The invitation was created but the staff profile could not be saved. The invitation account was rolled back.", 500);
  }

  try {
    await writeAudit({ actorStaffId: context.staff.id, action: "staff.invited", entityType: "staff_profile", entityId: profile.id, status: "sent", metadata: { role } });
  } catch {
    await admin.from("staff_profiles").update({ is_active: false, deleted_at: new Date().toISOString() }).eq("id", profile.id);
    await admin.auth.admin.updateUserById(invitation.user.id, { ban_duration: "876000h" });
    return jsonError("The staff profile was created but its audit event failed; the account has been disabled pending review.", 500);
  }

  return Response.json({ ok: true, staff: profile, invitation_pending: true }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function PATCH(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the primary doctor can update staff access.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const staffId = typeof body.staff_id === "string" ? body.staff_id : "";
  const active = body.is_active;
  if (!staffId || typeof active !== "boolean") return jsonError("A staff ID and access status are required.");
  if (staffId === context.staff.id) return jsonError("You cannot deactivate your own doctor account.");
  const admin = createSupabaseAdminClient();
  const { data: target, error: targetError } = await admin.from("staff_profiles")
    .select("id,auth_user_id,is_primary_doctor,invitation_accepted_at").eq("id", staffId).maybeSingle();
  if (targetError || !target) return jsonError("Staff record not found.", 404);
  if (target.is_primary_doctor) return jsonError("The primary doctor account cannot be deactivated here.", 403);
  if (active && !target.invitation_accepted_at) return jsonError("This staff member must accept the invitation before access can be reactivated.", 409);

  const { error } = await admin.from("staff_profiles").update({
    is_active: active,
    deleted_at: null,
  }).eq("id", staffId);
  if (error) return jsonError("Unable to update staff access.", 500);
  if (target.auth_user_id) {
    const { error: authError } = await admin.auth.admin.updateUserById(target.auth_user_id, {
      ban_duration: active ? "none" : "876000h",
    });
    if (authError) {
      await admin.from("staff_profiles").update({ is_active: !active, deleted_at: null }).eq("id", staffId);
      return jsonError("Staff access could not be fully updated. The profile change was rolled back.", 500);
    }
  }
  try {
    await writeAudit({ actorStaffId: context.staff.id, action: active ? "staff.reactivated" : "staff.deactivated", entityType: "staff_profile", entityId: staffId });
  } catch {
    return jsonError("Staff access was updated, but the audit event failed. Review the audit log before continuing.", 500);
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}


export async function DELETE(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(context)) return jsonError("Only the primary doctor can delete staff accounts.", 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const staffId = typeof body.staff_id === "string" ? body.staff_id : "";
  if (!staffId) return jsonError("A staff ID is required.");
  if (staffId === context.staff.id) return jsonError("You cannot delete your own doctor account.");

  const admin = createSupabaseAdminClient();
  const { data: target, error: targetError } = await admin.from("staff_profiles")
    .select("id,auth_user_id,full_name,email,role,is_active,is_primary_doctor,created_by,created_at,updated_at,deleted_at")
    .eq("id", staffId).maybeSingle();
  if (targetError || !target) return jsonError("Staff record not found.", 404);
  if (target.is_primary_doctor) return jsonError("The primary doctor account cannot be deleted.", 403);

  // Keep the staff profile as a historical reference: clinical records, appointments,
  // prescriptions and audit entries intentionally reference staff_profiles with RESTRICT.
  // Removing the row would break those records. Disable and hide the profile, then remove
  // the Supabase Auth identity so the person can no longer sign in.
  const deletedAt = new Date().toISOString();
  const { error: profileUpdateError } = await admin.from("staff_profiles")
    .update({ is_active: false, deleted_at: deletedAt })
    .eq("id", staffId);
  if (profileUpdateError) {
    await writeAudit({ actorStaffId: context.staff.id, action: "staff.deleted", entityType: "staff_profile", entityId: staffId, status: "failed", metadata: { role: target.role, email: target.email, reason: "Profile could not be archived" } }).catch(()=>{});
    return jsonError("Unable to deactivate and archive the staff profile. The account was not removed.", 500);
  }

  if (target.auth_user_id) {
    const { error: authDeleteError } = await admin.auth.admin.deleteUser(target.auth_user_id);
    if (authDeleteError) {
      const { error: restoreError } = await admin.from("staff_profiles")
        .update({ is_active: target.is_active, deleted_at: target.deleted_at })
        .eq("id", staffId);
      if (restoreError) {
        await writeAudit({ actorStaffId: context.staff.id, action: "staff.deleted", entityType: "staff_profile", entityId: staffId, status: "failed", metadata: { role: target.role, email: target.email, reason: "Auth deletion failed and profile restoration failed" } }).catch(()=>{});
      return jsonError("The sign-in account could not be removed and the staff profile could not be restored. Immediate administrator review is required.", 500);
      }
      await writeAudit({ actorStaffId: context.staff.id, action: "staff.deleted", entityType: "staff_profile", entityId: staffId, status: "failed", metadata: { role: target.role, email: target.email, reason: "Auth deletion failed; profile restored" } }).catch(()=>{});
      return jsonError("The sign-in account could not be removed. The staff profile was restored; no deletion was completed.", 500);
    }
  }

  await writeAudit({ actorStaffId: context.staff.id, action: "staff.deleted", entityType: "staff_profile", entityId: staffId, status: "successful", metadata: { role: target.role, email: target.email, full_name: target.full_name, archived: true } });
  return Response.json({ ok: true, archived: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
