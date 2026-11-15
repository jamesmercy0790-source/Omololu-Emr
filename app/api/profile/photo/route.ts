import { NextRequest } from "next/server";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const maxBytes = 5 * 1024 * 1024;
function detectImage(bytes: Uint8Array): { type: string; ext: string } | null {
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return {type:"image/png",ext:"png"};
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {type:"image/jpeg",ext:"jpg"};
  if(bytes.length>=12&&new TextDecoder().decode(bytes.slice(0,4))==="RIFF"&&new TextDecoder().decode(bytes.slice(8,12))==="WEBP")return {type:"image/webp",ext:"webp"};
  return null;
}

export async function GET() {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("staff_profiles").select("profile_photo_key").eq("id", staff.staff.id).maybeSingle();
  if (error) return jsonError("Unable to load profile photo.", 500);
  if (!data?.profile_photo_key) return Response.json({ ok: true, url: null }, { headers: { "Cache-Control": "no-store" } });
  const url = await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: getR2BucketName(), Key: data.profile_photo_key }), { expiresIn: 900 });
  return Response.json({ ok: true, url }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (staff.staff.role !== "doctor") return jsonError("Only the doctor can change this profile photo.", 403);
  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File)) return jsonError("Choose a profile photo.");
  if (file.size < 1 || file.size > maxBytes) return jsonError("Choose an image up to 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImage(bytes);
  if (!detected) return jsonError("This image format is not supported. Choose a real JPEG, PNG or WebP image.");
  const bucket = getR2BucketName();
  const client = getR2Client();
  const key = `staff/${staff.staff.id}/profile/${crypto.randomUUID()}.${detected.ext}`;
  try {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: detected.type, ContentLength: bytes.byteLength }));
    const admin = createSupabaseAdminClient();
    const { data: previous } = await admin.from("staff_profiles").select("profile_photo_key").eq("id", staff.staff.id).maybeSingle();
    const { error } = await admin.from("staff_profiles").update({ profile_photo_key: key }).eq("id", staff.staff.id);
    if (error) throw new Error("Profile photo could not be saved.");
    try {
      await writeAudit({ actorStaffId: staff.staff.id, action: "staff.profile_photo_updated", entityType: "staff_profile", entityId: staff.staff.id });
    } catch {
      await admin.from("staff_profiles").update({ profile_photo_key: previous?.profile_photo_key ?? null }).eq("id", staff.staff.id);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
      return jsonError("The audit record could not be saved, so the profile photo change was rolled back.", 500);
    }
    if (previous?.profile_photo_key) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: previous.profile_photo_key })).catch(() => undefined);
    const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 900 });
    return Response.json({ ok: true, url }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    return jsonError("Profile photo upload failed. Please try again.", 500);
  }
}
