import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { locations, taskRows, taskWhere } from "@/lib/queries";
import { STATUSES, statusOf } from "@/lib/status";
import { dmy, dt } from "@/lib/fmt";
import { BRAND } from "@/lib/brand";
import { PrintButton } from "@/app/ui/PrintButton";
import { sv, type SP } from "@/app/ui/bits";
import { getT } from "@/lib/i18n/server";

export default async function ReportView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { t: tr, tag } = await getT();
  const { u, p } = await projectPage(id);
  const type = ["tasks", "list", "summary", "photos"].includes(sv(sp, "type")) ? sv(sp, "type") : "tasks";
  const inc = (Array.isArray(sp.inc) ? sp.inc : sp.inc ? [sp.inc] : []) as string[];
  const f = { status: sv(sp, "status") || "all", category: sv(sp, "category"), assignee: sv(sp, "assignee"), location: sv(sp, "location"), tag: sv(sp, "tag"), due: sv(sp, "due"), q: "" };
  const { where, args } = await taskWhere(p.id, f, u.uid);
  const [tasks, locs] = await Promise.all([taskRows(where, args, "t.number"), locations(p.id)]);
  const locPath = new Map(locs.map((l) => [l.id, l.path]));
  const back = `/projects/${p.id}/reports`;
  const ids = tasks.map((t) => t.id);

  const checks = type === "tasks" && inc.includes("checklist") && ids.length
    ? await q<{ task_id: number; text: string; done: boolean }>("SELECT task_id, text, done FROM task_checks WHERE task_id = ANY($1) ORDER BY sort, id", [ids]) : [];
  const msgs = type === "tasks" && inc.includes("messages") && ids.length
    ? await q<{ task_id: number; body: string; created_at: string; name: string | null }>("SELECT m.task_id, m.body, m.created_at, u.name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.task_id = ANY($1) ORDER BY m.created_at", [ids]) : [];
  const pics = (type === "tasks" && inc.includes("photos") && ids.length) || type === "photos"
    ? await q<{ id: number; task_id: number | null; name: string; taken_on: string | null; number: number | null }>(
      `SELECT f.id, f.task_id, f.name, f.taken_on, t.number FROM files f LEFT JOIN tasks t ON t.id = f.task_id
       WHERE f.project_id = $1 AND f.kind = 'photo' AND ${type === "photos" ? "(f.task_id IS NULL OR f.task_id = ANY($2))" : "f.task_id = ANY($2)"} ORDER BY f.taken_on, f.id`, [p.id, ids]) : [];
  const today = new Date().toLocaleDateString(tag, { day: "2-digit", month: "long", year: "numeric" });
  const title = { tasks: tr("Task report"), list: tr("Task list"), summary: tr("Status summary"), photos: tr("Photo report") }[type];
  const filterText = [f.status !== "all" && tr("status: {status}", { status: f.status }), f.category && tr("category filter"), f.assignee && tr("assignee filter"), f.location && tr("location filter"), f.tag && tr("tag filter"), f.due && (f.due === "overdue" ? tr("overdue") : f.due)].filter(Boolean).join(" · ");

  return (
    <div className="main">
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <Link href={back} className="btn ghost sm">‹ {tr("Back to reports")}</Link><PrintButton />
      </div>
      <div className="report">
        <div className="spread"><h1>{title}</h1><span className="muted">{today}</span></div>
        <div className="muted" style={{ margin: "4px 0 6px" }}>{BRAND.name} · {p.name}{p.address && ` · ${p.address}`}</div>
        <div className="muted small">{tasks.length === 1 ? tr("1 task") : tr("{n} tasks", { n: tasks.length })}{filterText && ` · ${filterText}`}</div>

        {type === "summary" && (
          <table style={{ marginTop: 14 }}>
            <thead><tr><th>{tr("Status")}</th><th>{tr("Tasks")}</th></tr></thead>
            <tbody>
              {STATUSES.map((s) => <tr key={s.key}><td>{tr(s.label)}</td><td>{tasks.filter((t) => t.status === s.key).length}</td></tr>)}
              <tr><td><b>{tr("Total")}</b></td><td><b>{tasks.length}</b></td></tr>
            </tbody>
          </table>
        )}

        {type === "list" && (
          <table style={{ marginTop: 14 }}>
            <thead><tr><th>#</th><th>{tr("Task")}</th><th>{tr("Status")}</th><th>{tr("Category")}</th><th>{tr("Assigned")}</th><th>{tr("Location")}</th><th>{tr("Due")}</th></tr></thead>
            <tbody>
              {tasks.map((t) => <tr key={t.id}><td>{t.number}</td><td>{t.title}</td><td>{tr(statusOf(t.status).label)}</td><td>{t.category}</td><td>{t.assignee}</td><td>{t.location_id ? locPath.get(t.location_id) : ""}</td><td>{dmy(t.end_date)}</td></tr>)}
            </tbody>
          </table>
        )}

        {type === "tasks" && tasks.map((t) => (
          <div key={t.id} className="tk">
            <div className="spread"><b style={{ fontSize: 15 }}>#{t.number} {t.title}</b><span style={{ fontWeight: 700, color: statusOf(t.status).color }}>{tr(statusOf(t.status).label)}</span></div>
            <div className="muted small">
              {[t.category, t.assignee && tr("Assigned to {name}", { name: t.assignee }), t.location_id && locPath.get(t.location_id), t.end_date && tr("Due {date}", { date: dmy(t.end_date) }), t.sheet_number && tr("Plan {number}", { number: t.sheet_number })].filter(Boolean).join(" · ")}
            </div>
            {inc.includes("description") && t.description && <p style={{ margin: "6px 0", whiteSpace: "pre-wrap" }}>{t.description}</p>}
            {checks.filter((c) => c.task_id === t.id).map((c, i) => <div key={i} className="small">{c.done ? "☑" : "☐"} {c.text}</div>)}
            {msgs.filter((m) => m.task_id === t.id).map((m, i) => <div key={i} className="small" style={{ marginTop: 4 }}><b>{m.name}</b> ({dt(m.created_at)}): {m.body}</div>)}
            {pics.filter((x) => x.task_id === t.id).length > 0 && (
              <div className="thumbs" style={{ marginTop: 6 }}>{pics.filter((x) => x.task_id === t.id).slice(0, 6).map((x) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={x.id} src={`/files/${x.id}`} alt={x.name} />))}</div>
            )}
          </div>
        ))}

        {type === "photos" && (
          pics.length === 0 ? <p className="muted">{tr("No photos.")}</p> : (
            <div className="gallery" style={{ marginTop: 14 }}>
              {pics.map((x) => (
                <figure key={x.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/files/${x.id}`} alt={x.name} />
                  <figcaption>{x.name}<div className="muted">{x.number ? `${tr("Task #{n}", { n: x.number })} · ` : ""}{dmy(x.taken_on)}</div></figcaption>
                </figure>
              ))}
            </div>
          )
        )}
        {tasks.length === 0 && type !== "photos" && <p className="muted" style={{ marginTop: 14 }}>{tr("No tasks match these filters.")}</p>}
      </div>
    </div>
  );
}
