import type { Metadata } from "next";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  let version = "default";
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin.from("hospital_branding").select("updated_at").eq("id", 1).maybeSingle();
    if (data?.updated_at) version = encodeURIComponent(data.updated_at);
  } catch {
    // Keep a stable fallback if branding metadata is temporarily unavailable.
  }
  return {
    title: "Omololu Health Desk",
    description: "Private medical records workspace for Omololu Hospital.",
    robots: { index: false, follow: false },
    icons: { icon: "/favicon?v=" + version },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (<html lang="en"><body>{children}</body></html>);
}
