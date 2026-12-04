"use client";
import { useT } from "@/lib/i18n/client";

export function PrintButton({ label = "Print / Save as PDF" }: { label?: string }) {
  const { t } = useT();
  return <button onClick={() => window.print()}>{t(label)}</button>;
}
