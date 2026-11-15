import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Omololu Health Desk",
  description: "Private medical records workspace for Omololu Hospital.",
  robots: { index: false, follow: false },
  icons: { icon: "/icon" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
