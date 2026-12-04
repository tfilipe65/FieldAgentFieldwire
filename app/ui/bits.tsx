import { initials } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

// The status pills are client components (they translate their own label).
export { Badge, OptBadge, StatusBadge } from "./Badges";

export function Avatar({ name, lg }: { name: string | null; lg?: boolean }) {
  return <span className={`avatar${lg ? " lg" : ""}`} title={name ?? ""}>{name ? initials(name) : "–"}</span>;
}
/** The green "saved" / red error bar. `ok` is English text, translated here. Error texts arrive already translated. */
export async function Flash({ sp, ok = "Saved." }: { sp: Record<string, string | string[] | undefined>; ok?: string }) {
  if (typeof sp.error === "string") return <div className="msg err noprint">{sp.error}</div>;
  if (sp.saved === "1") { const { t } = await getT(); return <div className="msg ok noprint">{t(ok)}</div>; }
  return null;
}
export function Hidden({ values }: { values: Record<string, string | number | null | undefined> }) {
  return <>{Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v ?? ""} />)}</>;
}
export type SP = Record<string, string | string[] | undefined>;
export const sv = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
/** Builds a link that keeps the current query string and changes some keys. */
export function href(base: string, sp: SP, change: Record<string, string | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v !== "" && k !== "error" && k !== "saved") p.set(k, v);
  for (const [k, v] of Object.entries(change)) { if (v === null || v === "") p.delete(k); else p.set(k, v); }
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}
