import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from("hospital_branding").select("logo_storage_key").eq("id", 1).maybeSingle();
    if (error || !data?.logo_storage_key) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } });

    const object = await getR2Client().send(new GetObjectCommand({ Bucket: getR2BucketName(), Key: data.logo_storage_key }));
    if (!object.Body) return new Response(null, { status: 404 });

    const bytes = await object.Body.transformToByteArray();
    return new Response(bytes, {
      headers: {
        "Content-Type": object.ContentType || "image/png",
        "Content-Disposition": "inline",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } });
  }
}
