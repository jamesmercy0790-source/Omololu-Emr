import { getStaffContext, jsonError } from "@/lib/server/auth";
export const dynamic="force-dynamic";
export async function GET(){const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);return Response.json({ok:true,staff:c.staff},{headers:{"Cache-Control":"no-store, max-age=0"}});}
