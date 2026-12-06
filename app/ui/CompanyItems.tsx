import Link from "next/link";
import { q } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { ITEM_STATUSES } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";
import { OptBadge } from "./bits";

type Row = { ref_no: number | null; topic: string; area: string | null; status: string; due_date: string | null; meeting_id: number; series: string | null; series_no: number | null; meeting_date: string };

/** The items of the company meetings (the production meeting) that are tagged with this project and not closed yet. */
export async function CompanyItems({ projectId }: { projectId: number }) {
  const { t } = await getT();
  const rows = await q<Row>(
    `SELECT * FROM (
       SELECT DISTINCT ON (i.item_key) i.ref_no, i.topic, i.area, i.status, i.due_date, m.id AS meeting_id, m.series, m.series_no, m.meeting_date
         FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id
        WHERE m.project_id IS NULL AND i.project_id = $1
        ORDER BY i.item_key, m.meeting_date DESC, m.number DESC, i.id DESC) x
     WHERE x.status <> 'closed' ORDER BY x.series, x.ref_no`, [projectId]);
  if (rows.length === 0) return null;
  const t0 = today();
  return (
    <div className="main" style={{ paddingTop: 0 }}>
      <div className="card">
        <div className="spread"><h2>{t("Open items from the production meetings")} <span className="muted small">{rows.length}</span></h2><Link className="btn ghost sm" href={`/meetings?project=${projectId}`}>{t("Minutes of every meeting")}</Link></div>
        <div className="stack" style={{ gap: 6 }}>
          {rows.map((r) => (
            <div key={`${r.meeting_id}-${r.ref_no}`} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <span className="muted small" style={{ minWidth: 34 }}>#{r.ref_no}</span>
              <div className="grow">
                {r.topic}
                <div className="muted small">
                  <Link href={`/meetings/${r.meeting_id}`}>{r.series ? t(r.series) : t("Meeting")} #{r.series_no}</Link> · {dmy(r.meeting_date)}
                  {r.due_date && <> · {t("due")} <span className={r.due_date < t0 ? "overdue" : ""}>{dmy(r.due_date)}</span></>}
                </div>
              </div>
              <OptBadge list={ITEM_STATUSES} k={r.status} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
