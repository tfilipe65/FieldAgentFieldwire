import { optOf, type Opt } from "@/lib/controls";
import { statusOf } from "@/lib/status";
import { initials } from "@/lib/fmt";

export function StatusBadge({ s }: { s: string }) {
  const st = statusOf(s);
  return <span className="status" style={{ borderColor: st.color, color: st.color }}><i style={{ background: st.color }} />{st.label}</span>;
}
export function Avatar({ name, lg }: { name: string | null; lg?: boolean }) {
  return <span className={`avatar${lg ? " lg" : ""}`} title={name ?? ""}>{name ? initials(name) : "–"}</span>;
}
export function Flash({ sp, ok = "Saved." }: { sp: Record<string, string | string[] | undefined>; ok?: string }) {
  if (typeof sp.error === "string") return <div className="msg err noprint">{sp.error}</div>;
  if (sp.saved === "1") return <div className="msg ok noprint">{ok}</div>;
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

/** A coloured pill for any status from lib/controls.ts. */
export function Badge({ label, color }: { label: string; color: string }) {
  return <span className="status" style={{ borderColor: color, color }}><i style={{ background: color }} />{label}</span>;
}
/** A status pill looked up from one of the option lists in lib/controls.ts. */
export function OptBadge({ list, k }: { list: readonly Opt[]; k: string | null | undefined }) {
  const o = optOf(list, k);
  return <Badge label={o.label} color={o.color} />;
}
