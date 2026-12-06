"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setMinuteItemStatus } from "@/app/actions/minutes";
import { ITEM_STATUSES } from "@/lib/controls";
import { useT } from "@/lib/i18n/client";

/** The status menu of a minute item: changing it saves at once and redraws the page. */
export function ItemStatus({ projectId, meetingId, itemId, value }: { projectId: number | null; meetingId: number; itemId: number; value: string }) {
  const { t } = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const color = ITEM_STATUSES.find((o) => o.key === value)?.color ?? "#7a8796";
  return (
    <select value={value} disabled={pending} aria-label={t("Status")} className="itemstatus" style={{ borderColor: color, color }}
      onChange={(e) => {
        const fd = new FormData();
        if (projectId) fd.set("project_id", String(projectId)); fd.set("id", String(meetingId)); fd.set("item", String(itemId)); fd.set("status", e.target.value);
        start(async () => { await setMinuteItemStatus(fd); router.refresh(); });
      }}>
      {ITEM_STATUSES.map((o) => <option key={o.key} value={o.key}>{t(o.label)}</option>)}
    </select>
  );
}
