import type { Metadata, Viewport } from "next";
import { BRAND } from "@/lib/brand";
import { getT } from "@/lib/i18n/server";
import { LangProvider } from "@/lib/i18n/client";
import { RegisterSW } from "./ui/RegisterSW";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: BRAND.name, description: t(BRAND.tagline), appleWebApp: { capable: true, title: BRAND.short, statusBarStyle: "black-translucent" } };
}

export const viewport: Viewport = { themeColor: "#14263a" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang === "pt" ? "pt-PT" : "en"}>
      <body><LangProvider lang={lang}>{children}</LangProvider><RegisterSW /></body>
    </html>
  );
}
