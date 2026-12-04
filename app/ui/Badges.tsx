"use client";
// Status pills. Client components so the label can be translated wherever they are used.
import { optOf, type Opt } from "@/lib/controls";
import { statusOf } from "@/lib/status";
import { useT } from "@/lib/i18n/client";

export function StatusBadge({ s }: { s: string }) {
  const { t } = useT();
  const st = statusOf(s);
  return <span className="status" style={{ borderColor: st.color, color: st.color }}><i style={{ background: st.color }} />{t(st.label)}</span>;
}
/** A coloured pill for any status from lib/controls.ts. */
export function Badge({ label, color }: { label: string; color: string }) {
  const { t } = useT();
  return <span className="status" style={{ borderColor: color, color }}><i style={{ background: color }} />{t(label)}</span>;
}
/** A status pill looked up from one of the option lists in lib/controls.ts. */
export function OptBadge({ list, k }: { list: readonly Opt[]; k: string | null | undefined }) {
  const o = optOf(list, k);
  return <Badge label={o.label} color={o.color} />;
}
