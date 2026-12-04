import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { statusOf } from "@/lib/status";
import { achieveMilestone, deleteMilestone, saveMilestone } from "@/app/actions/milestones";
import { ConfirmButton } from "@/app/ui/Confirm";
import { GanttChart, type GanttMark, type GanttRow } from "@/app/ui/Gantt";
import { Flash, Hidden, StatusBadge, sv, type SP } from "@/app/ui/bits";
import { getT } from "@/lib/i18n/server";

type Ms = { id: number; name: string; due_date: string; completed_on: string | null; color: string; notes: string | null };
type Linked = { milestone_id: number; id: number; number: number; title: string; status: string; start_date: string | null; end_date: string | null };

export default async function Milestones({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const { t: tr } = await getT();
  const [ms, linked, tasks] = await Promise.all([
    q<Ms>("SELECT id, name, due_date, completed_on, color, notes FROM milestones WHERE project_id = $1 ORDER BY due_date, id", [p.id]),
    q<Linked>(
      `SELECT mt.milestone_id, t.id, t.number, t.title, t.status, t.start_date, t.end_date FROM milestone_tasks mt JOIN tasks t ON t.id = mt.task_id
       JOIN milestones m ON m.id = mt.milestone_id WHERE m.project_id = $1 ORDER BY COALESCE(t.start_date, t.end_date), t.number`, [p.id]),
    canEdit && (sp.new === "1" || sp.edit)
      ? q<{ id: number; number: number; title: string; status: string }>("SELECT id, number, title, status FROM tasks WHERE project_id = $1 ORDER BY number DESC", [p.id]) : Promise.resolve([]),
  ]);
  const base = `/projects/${p.id}/milestones`, tasksBase = `/projects/${p.id}/tasks`;
  const t0 = today();
  const editId = Number(sv(sp, "edit")) || null;
  const editing = editId ? ms.find((m) => m.id === editId) : undefined;
  const showForm = canEdit && (sp.new === "1" || !!editing);
  const linkedTo = (mid: number) => linked.filter((l) => l.milestone_id === mid);
  const done = (l: { status: string }) => l.status === "completed" || l.status === "verified";
  const state = (m: Ms) => (m.completed_on ? "done" : m.due_date < t0 ? "late" : "open");
  const next = ms.find((m) => !m.completed_on);

  const marks: GanttMark[] = ms.map((m) => ({ key: String(m.id), date: m.due_date, color: m.color, name: m.name, done: !!m.completed_on }));
  // each milestone as a diamond, with its linked tasks as bars underneath
  const rows: GanttRow[] = ms.flatMap((m): GanttRow[] => [
    { key: `m${m.id}`, kind: "milestone", start: m.due_date, end: m.due_date, color: m.color, done: !!m.completed_on, title: `${m.name} · ${dmy(m.due_date)}`,
      label: <b style={{ color: m.color }}>◆ {m.name}</b> },
    ...linkedTo(m.id).filter((l) => l.start_date || l.end_date).map((l): GanttRow => ({
      key: `m${m.id}t${l.id}`, start: l.start_date, end: l.end_date, color: statusOf(l.status).color,
      label: <Link href={`${tasksBase}/${l.id}`} style={{ textDecoration: "none", paddingLeft: 18, display: "inline-block" }}><span className="muted">#{l.number}</span> {l.title}</Link>,
    })),
  ]);

  return (
    <>
      <div className="page-head">
        <h1>{tr("Milestones")}</h1>
        <span className="muted">{tr("{n}/{total} achieved", { n: ms.filter((m) => m.completed_on).length, total: ms.length })}{next && ` · ${tr("next: {name} on {date}", { name: next.name, date: dmy(next.due_date) })}`}</span>
        <Link className="btn ghost sm" href={`${tasksBase}?view=gantt`}>{tr("Open task Gantt")}</Link>
        {canEdit && <Link className="btn" href={`${base}?new=1`} style={{ marginLeft: "auto" }}>{tr("+ New milestone")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        {ms.length === 0 ? (
          <div className="empty">{tr("No milestones yet. Add the key dates (foundations complete, roof on, first fix, handover) and link tasks to them. They appear as diamonds on the task Gantt.")}</div>
        ) : (
          <div className="stack">
            <GanttChart head={tr("Milestone")} marks={marks} rows={rows} empty="" />
            <table className="t">
              <thead><tr><th></th><th>{tr("Milestone")}</th><th>{tr("Due")}</th><th>{tr("Status")}</th><th>{tr("Linked tasks")}</th><th>{tr("Progress")}</th><th></th></tr></thead>
              <tbody>
                {ms.map((m) => {
                  const ls = linkedTo(m.id), n = ls.filter(done).length, st = state(m);
                  const days = Math.round((new Date(m.due_date + "T00:00:00").getTime() - new Date(t0 + "T00:00:00").getTime()) / 86400000);
                  return (
                    <tr key={m.id}>
                      <td style={{ width: 24 }}><span style={{ display: "inline-block", width: 12, height: 12, background: m.color, transform: "rotate(45deg)", borderRadius: 2 }} /></td>
                      <td><b>{m.name}</b>{m.notes && <div className="muted small">{m.notes}</div>}</td>
                      <td className={st === "late" ? "overdue" : ""}>{dmy(m.due_date)}</td>
                      <td>
                        {st === "done" && <span className="chip" style={{ background: "#dff3e5", color: "#1c7a37" }}>{tr("Achieved {date}", { date: dmy(m.completed_on) })}</span>}
                        {st === "late" && <span className="chip" style={{ background: "#fde8e9", color: "#d6343a" }}>{days === -1 ? tr("1 day late") : tr("{n} days late", { n: -days })}</span>}
                        {st === "open" && <span className="chip">{days === 0 ? tr("Today") : days === 1 ? tr("in 1 day") : tr("in {n} days", { n: days })}</span>}
                      </td>
                      <td className="small">{ls.length === 0 ? <span className="muted">{tr("none linked")}</span> : ls.map((l) => <div key={l.id}><Link href={`${tasksBase}/${l.id}`}>#{l.number} {l.title}</Link> <StatusBadge s={l.status} /></div>)}</td>
                      <td style={{ minWidth: 110 }}>{ls.length > 0 && <><div className="progress"><div style={{ width: `${(n / ls.length) * 100}%` }} /></div><span className="muted small">{tr("{n}/{total} tasks done", { n, total: ls.length })}</span></>}</td>
                      <td className="n" style={{ whiteSpace: "nowrap" }}>
                        {canEdit && (
                          <span className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                            <form action={achieveMilestone}><Hidden values={{ project_id: p.id, id: m.id, reopen: m.completed_on ? "1" : "" }} /><button className="ghost sm">{m.completed_on ? tr("Reopen") : tr("Mark achieved")}</button></form>
                            <Link className="btn ghost sm" href={`${base}?edit=${m.id}`}>{tr("Edit")}</Link>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="modal-bg">
          <div className="modal narrow">
            <form action={saveMilestone}>
              <Hidden values={{ project_id: p.id, id: editing?.id }} />
              <h2>{editing ? tr("Edit milestone") : tr("New milestone")}</h2>
              <div className="fields">
                <label className="f wide"><span>{tr("Name")}</span><input name="name" required autoFocus defaultValue={editing?.name} placeholder={tr("Roof watertight")} /></label>
                <label className="f"><span>{tr("Due date")}</span><input type="date" name="due_date" required defaultValue={editing?.due_date} /></label>
                <label className="f"><span>{tr("Colour")}</span><input type="color" name="color" defaultValue={editing?.color ?? "#8e4ec6"} style={{ height: 34, padding: 2 }} /></label>
                {editing && <label className="f"><span>{tr("Achieved on")}</span><input type="date" name="completed_on" defaultValue={editing.completed_on ?? ""} /></label>}
                <label className="f wide"><span>{tr("Notes")}</span><textarea name="notes" rows={2} defaultValue={editing?.notes ?? ""} /></label>
                <div className="f wide"><span>{tr("Tasks that must be done for this milestone")}</span>
                  <div className="checks">
                    {tasks.length === 0 && <span className="muted">{tr("No tasks yet.")}</span>}
                    {tasks.map((t) => (
                      <label key={t.id}><input type="checkbox" name="task_ids" value={t.id} defaultChecked={!!editing && linkedTo(editing.id).some((l) => l.id === t.id)} />
                        <span className="muted">#{t.number}</span> {t.title} <StatusBadge s={t.status} /></label>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row" style={{ marginTop: 14 }}><button>{tr("Save")}</button><Link className="btn ghost" href={base}>{tr("Cancel")}</Link></div>
            </form>
            {editing && (
              <form action={deleteMilestone} style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <Hidden values={{ project_id: p.id, id: editing.id }} />
                <ConfirmButton className="link muted small" message={tr("Delete this milestone? The linked tasks are not touched.")}>{tr("Delete this milestone")}</ConfirmButton>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
