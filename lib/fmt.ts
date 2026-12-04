// Client-safe formatting helpers.
import { makeT, type TFn } from "@/lib/i18n/core";
export const dmy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const p2 = (n: number) => String(n).padStart(2, "0");
export const dt = (d: string | Date | null | undefined) => {
  if (!d) return "";
  const x = typeof d === "string" ? new Date(d) : d;
  return `${p2(x.getDate())}/${p2(x.getMonth() + 1)}/${x.getFullYear()} ${p2(x.getHours())}:${p2(x.getMinutes())}`;
};
export const iso = (x: Date) => `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
export const today = () => iso(new Date());
export const kb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
/** "2 h ago". Pass the page's t so it reads in the chosen language. */
export function ago(d: string | Date, t: TFn = makeT("en")) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return t("just now");
  if (s < 3600) return t("{n} min ago", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} h ago", { n: Math.floor(s / 3600) });
  return t("{n} d ago", { n: Math.floor(s / 86400) });
}
