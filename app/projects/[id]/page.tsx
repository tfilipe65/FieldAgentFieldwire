import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { STATUSES } from "@/lib/status";
import { ago, today } from "@/lib/fmt";
import { Avatar } from "@/app/ui/bits";
import { CHANGE_AMOUNT } from "@/lib/records";
import { dmy } from "@/lib/fmt";
import { eur, optOf, WEATHER } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

export default async function Overview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { p } = await projectPage(id);
  const { t, tag } = await getT();
  const base = `/projects/${p.id}`;
  const byStatus = new Map((await q<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM tasks WHERE project_id = $1 GROUP BY status", [p.id])).map((r) => [r.status, r.n]));
  const total = [...byStatus.values()].reduce((a, b) => a + b, 0);
  const overdue = (await q<{ n: number }>("SELECT count(*)::int AS n FROM tasks WHERE project_id = $1 AND status IN ('p1','p2','p3') AND end_date < $2", [p.id, today()]))[0].n;
  const byCat = await q<{ name: string; color: string; n: number }>(
    `SELECT COALESCE(c.name, 'No category') AS name, COALESCE(c.color, '#9aa5b1') AS color, count(*)::int AS n FROM tasks t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.project_id = $1 AND t.status IN ('p1','p2','p3') GROUP BY 1, 2 ORDER BY n DESC LIMIT 8`, [p.id]);
  const byWho = await q<{ name: string; n: number }>(
    `SELECT COALESCE(u.name, 'Unassigned') AS name, count(*)::int AS n FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
     WHERE t.project_id = $1 AND t.status IN ('p1','p2','p3') GROUP BY 1 ORDER BY n DESC LIMIT 8`, [p.id]);
  const feed = await q<{ id: number; entity: string; entity_id: number | null; action: string; detail: string | null; at: string; name: string | null }>(
    `SELECT a.id, a.entity, a.entity_id, a.action, a.detail, a.at, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.project_id = $1 ORDER BY a.at DESC, a.id DESC LIMIT 12`, [p.id]);
  const photos = await q<{ id: number; name: string }>("SELECT id, name FROM files WHERE project_id = $1 AND kind = 'photo' ORDER BY uploaded_at DESC LIMIT 6", [p.id]);
  const plans = await q<{ id: number; number: string; title: string; file_id: number; mime: string; pins: number }>(
    `SELECT s.id, s.number, s.title, v.file_id, f.mime, (SELECT count(*)::int FROM tasks t WHERE t.sheet_id = s.id AND t.status IN ('p1','p2','p3')) AS pins
     FROM plan_sheets s JOIN plan_versions v ON v.sheet_id = s.id AND v.version_no = (SELECT MAX(version_no) FROM plan_versions WHERE sheet_id = s.id)
     JOIN files f ON f.id = v.file_id WHERE s.project_id = $1 ORDER BY s.number LIMIT 4`, [p.id]);
  const ctl = (await q<{ rfis: number; rfis_late: number; subs: number; subs_late: number; pending: number; approved: number; safety: number }>(
    `SELECT (SELECT count(*)::int FROM rfis WHERE project_id = $1 AND status = 'open') AS rfis,
       (SELECT count(*)::int FROM rfis WHERE project_id = $1 AND status = 'open' AND answered_at IS NULL AND due_date < $2) AS rfis_late,
       (SELECT count(*)::int FROM submittals WHERE project_id = $1 AND status IN ('open','in_review','revise')) AS subs,
       (SELECT count(*)::int FROM submittals WHERE project_id = $1 AND status IN ('open','in_review','revise') AND due_date < $2) AS subs_late,
       (SELECT count(*)::int FROM changes WHERE project_id = $1 AND status = 'pending') AS pending,
       (SELECT COALESCE(SUM(${CHANGE_AMOUNT}),0) FROM changes c WHERE c.project_id = $1 AND c.status = 'approved') AS approved,
       (SELECT count(*)::int FROM safety_entries WHERE project_id = $1 AND status = 'open') AS safety`, [p.id, today()]))[0];
  const nextMs = (await q<{ name: string; due_date: string; color: string }>("SELECT name, due_date, color FROM milestones WHERE project_id = $1 AND completed_on IS NULL ORDER BY due_date LIMIT 1", [p.id]))[0];
  const wx = (await q<{ log_date: string; conditions: string; temp_high: number | null; work_impact: string }>("SELECT log_date, conditions, temp_high, work_impact FROM weather_log WHERE project_id = $1 ORDER BY log_date DESC LIMIT 1", [p.id]))[0];
  const maxCat = Math.max(1, ...byCat.map((c) => c.n)), maxWho = Math.max(1, ...byWho.map((c) => c.n));
  const SECTION: Record<string, string> = { rfi: "rfis", submittal: "submittals", change: "changes", meeting: "meetings", milestone: "milestones", safety: "safety", trade: "trades" };
  const link = (e: { entity: string; entity_id: number | null }) =>
    SECTION[e.entity] ? (["milestone", "safety", "trade"].includes(e.entity) ? `${base}/${SECTION[e.entity]}` : e.entity_id ? `${base}/${SECTION[e.entity]}/${e.entity_id}` : null) :
    e.entity === "task" && e.entity_id ? `${base}/tasks/${e.entity_id}` : e.entity === "plan" && e.entity_id ? `${base}/plans/${e.entity_id}` : e.entity === "form" && e.entity_id ? `${base}/forms/${e.entity_id}` : null;

  // sentence with links inside: the translated text has {plans} and {create} markers, filled with the links
  const noTasks = t("No tasks yet. Open {plans} to drop a pin, or {create}.").split(/({plans}|{create})/).map((part, i) =>
    part === "{plans}" ? <Link key={i} href={`${base}/plans`}>{t("Plans")}</Link> : part === "{create}" ? <Link key={i} href={`${base}/tasks?new=1`}>{t("create a task")}</Link> : part);

  return (
    <>
      <div className="page-head">
        <h1>{p.name}</h1>
        <span className="muted">{[p.code, p.address].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="main">
        <div className="kpis">
          {STATUSES.map((s) => (
            <Link key={s.key} href={`${base}/tasks?status=${s.key}`} className="kpi" style={{ "--c": s.color, textDecoration: "none" } as React.CSSProperties}>
              <span className="muted small">{t(s.label)}</span><b>{byStatus.get(s.key) ?? 0}</b>
            </Link>
          ))}
          <Link href={`${base}/tasks?due=overdue`} className="kpi" style={{ "--c": "#d6343a", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Overdue")}</span><b className={overdue ? "overdue" : ""}>{overdue}</b>
          </Link>
        </div>
        <div className="kpis">
          <Link href={`${base}/milestones`} className="kpi" style={{ "--c": nextMs?.color ?? "#8e4ec6", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Next milestone")}</span><b style={{ fontSize: 16 }}>{nextMs ? nextMs.name : "—"}</b><span className={`small ${nextMs && nextMs.due_date < today() ? "overdue" : "muted"}`}>{nextMs ? dmy(nextMs.due_date) : t("none set")}</span></Link>
          <Link href={`${base}/rfis`} className="kpi" style={{ "--c": "#2f80ed", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Open RFIs")}</span><b>{ctl.rfis}</b><span className={`small ${ctl.rfis_late ? "overdue" : "muted"}`}>{ctl.rfis_late ? t("{n} overdue", { n: ctl.rfis_late }) : t("none overdue")}</span></Link>
          <Link href={`${base}/submittals`} className="kpi" style={{ "--c": "#f5a524", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Submittals in review")}</span><b>{ctl.subs}</b><span className={`small ${ctl.subs_late ? "overdue" : "muted"}`}>{ctl.subs_late ? t("{n} overdue", { n: ctl.subs_late }) : t("none overdue")}</span></Link>
          <Link href={`${base}/changes`} className="kpi" style={{ "--c": "#e8801f", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Variations pending")}</span><b>{ctl.pending}</b><span className="muted small">{t("{amount} approved", { amount: eur(ctl.approved, tag) })}</span></Link>
          <Link href={`${base}/safety`} className="kpi" style={{ "--c": "#e5484d", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Open safety items")}</span><b>{ctl.safety}</b></Link>
          <Link href={`${base}/weather`} className="kpi" style={{ "--c": "#4f8fd8", textDecoration: "none" } as React.CSSProperties}>
            <span className="muted small">{t("Last weather entry")}</span><b style={{ fontSize: 18 }}>{wx ? `${WEATHER.find((w) => w.key === wx.conditions)?.icon ?? ""} ${t(optOf(WEATHER, wx.conditions).label)}` : "—"}</b><span className="muted small">{wx ? `${dmy(wx.log_date)}${wx.temp_high != null ? ` · ${wx.temp_high}°` : ""}` : t("not logged yet")}</span></Link>
        </div>
        {total === 0 && <div className="empty" style={{ marginBottom: 14 }}>{noTasks}</div>}
        <div className="grid c2">
          <div className="card">
            <h2>{t("Open tasks by category")}</h2>
            <div className="bars">
              {byCat.map((c) => <div key={c.name} className="bar-row" style={{ "--c": c.color } as React.CSSProperties}><span>{c.name === "No category" ? t("No category") : c.name}</span><div className="track"><div style={{ width: `${(c.n / maxCat) * 100}%` }} /></div><b>{c.n}</b></div>)}
              {byCat.length === 0 && <span className="muted">{t("Nothing open.")}</span>}
            </div>
          </div>
          <div className="card">
            <h2>{t("Open tasks by person")}</h2>
            <div className="bars">
              {byWho.map((c) => <div key={c.name} className="bar-row"><span>{c.name === "Unassigned" ? t("Unassigned") : c.name}</span><div className="track"><div style={{ width: `${(c.n / maxWho) * 100}%` }} /></div><b>{c.n}</b></div>)}
              {byWho.length === 0 && <span className="muted">{t("Nothing open.")}</span>}
            </div>
          </div>
          <div className="card">
            <h2>{t("Plans")}</h2>
            {plans.length === 0 ? <span className="muted">{t("No plans uploaded.")}</span> : (
              <div className="grid c3" style={{ gap: 10 }}>
                {plans.map((s) => (
                  <Link key={s.id} href={`${base}/plans/${s.id}`} style={{ textDecoration: "none" }}>
                    {s.mime.startsWith("image/") && (/* eslint-disable-next-line @next/next/no-img-element */
                      <img src={`/files/${s.file_id}`} alt="" style={{ width: "100%", height: 90, objectFit: "cover", border: "1px solid var(--line)", borderRadius: 4, display: "block" }} />)}
                    <b>{s.number}</b> <span className="muted small">{s.pins === 1 ? t("1 open pin") : t("{n} open pins", { n: s.pins })}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h2>{t("Recent photos")}</h2>
            {photos.length === 0 ? <span className="muted">{t("No photos yet.")}</span> : (
              <div className="thumbs">{photos.map((f) => (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={f.id} href={`/files/${f.id}`} target="_blank"><img src={`/files/${f.id}`} alt={f.name} /></a>))}</div>
            )}
          </div>
          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <h2>{t("Recent activity")}</h2>
            <div className="feed">
              {feed.map((e) => {
                const l = link(e);
                return (
                  <div key={e.id}><Avatar name={e.name} />
                    <div className="grow"><b>{e.name ?? t("System")}</b> {t(e.action)}{e.detail && <> — {l ? <Link href={l}>{e.detail}</Link> : e.detail}</>}
                      <div className="muted small">{ago(e.at, t)}</div></div></div>
                );
              })}
              {feed.length === 0 && <span className="muted">{t("Nothing has happened yet.")}</span>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
