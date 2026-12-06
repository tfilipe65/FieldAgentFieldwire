import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { assignable, categories, locations, tagsOf, taskRows, taskWhere, type TaskRow } from "@/lib/queries";
import { STATUSES, statusOf } from "@/lib/status";
import { dmy, iso, today } from "@/lib/fmt";
import { createTask } from "@/app/actions/tasks";
import { AutoForm } from "@/app/ui/AutoForm";
import { Flash, Hidden, StatusBadge, href, sv, type SP } from "@/app/ui/bits";
import { GanttChart, type GanttMark } from "@/app/ui/Gantt";
import { ScheduleChart } from "@/app/ui/ScheduleChart";
import type { Item } from "@/lib/schedule";
import { q } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { Board } from "./Board";
import { TaskFields } from "./TaskFields";

const VIEWS = [{ k: "list", l: "List" }, { k: "board", l: "Board" }, { k: "calendar", l: "Calendar" }, { k: "gantt", l: "Gantt" }];

export default async function Tasks({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { u, p, canEdit } = await projectPage(id);
  const { t: tr } = await getT();
  const view = VIEWS.some((v) => v.k === sv(sp, "view")) ? sv(sp, "view") : "list";
  const filter = { status: sv(sp, "status") || (view === "board" ? "all" : "open"), category: sv(sp, "category"), assignee: sv(sp, "assignee"), location: sv(sp, "location"), tag: sv(sp, "tag"), q: sv(sp, "q"), due: sv(sp, "due") };
  const { where, args } = await taskWhere(p.id, filter, u.uid);
  const [rows, cats, locs, people, tags] = await Promise.all([
    taskRows(where, args, view === "gantt" ? "COALESCE(t.start_date, t.end_date), t.number" : "t.number DESC"),
    categories(p.id), locations(p.id), assignable(p.id), tagsOf(p.id)]);
  const base = `/projects/${p.id}/tasks`;
  const scheduleItems = view === "gantt" ? await q<Item>("SELECT id, parent_id, sort_order, name, start_date, finish_date, percent_complete, milestone, resource, notes FROM schedule_items WHERE project_id = $1", [p.id]) : [];
  const marks: GanttMark[] = view === "gantt"
    ? (await q<{ id: number; name: string; due_date: string; completed_on: string | null; color: string }>("SELECT id, name, due_date, completed_on, color FROM milestones WHERE project_id = $1 ORDER BY due_date", [p.id]))
        .map((m) => ({ key: String(m.id), date: m.due_date, color: m.color, name: m.name, done: !!m.completed_on }))
    : [];
  const locPath = new Map(locs.map((l) => [l.id, l.path]));
  const t0 = today();
  const late = (r: TaskRow) => !!r.end_date && r.end_date < t0 && ["p1", "p2", "p3"].includes(r.status);

  return (
    <>
      <div className="page-head">
        <h1>{tr("Tasks")}</h1>
        <span className="muted">{tr("{n} shown", { n: rows.length })}</span>
        <div className="tabs">
          {VIEWS.map((v) => <Link key={v.k} href={href(base, sp, { view: v.k, new: null })} className={view === v.k ? "on" : ""}>{tr(v.l)}</Link>)}
        </div>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })}>{tr("+ New task")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} />
        <AutoForm className="filters">
          <input type="hidden" name="view" value={view} />
          <input className="search" type="search" name="q" defaultValue={filter.q} placeholder={tr("Search tasks or #number")} />
          <select name="status" defaultValue={filter.status} title={tr("Status")}>
            <option value="open">{tr("Open (P1 P2 P3)")}</option><option value="all">{tr("All statuses")}</option>
            {STATUSES.map((s) => <option key={s.key} value={s.key}>{tr(s.label)}</option>)}
          </select>
          <select name="category" defaultValue={filter.category} title={tr("Category")}>
            <option value="">{tr("All categories")}</option>{cats.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}<option value="none">{tr("No category")}</option>
          </select>
          <select name="assignee" defaultValue={filter.assignee} title={tr("Assigned to")}>
            <option value="">{tr("Anyone")}</option><option value="me">{tr("Assigned to me")}</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">{tr("Unassigned")}</option>
          </select>
          <select name="location" defaultValue={filter.location} title={tr("Location")}>
            <option value="">{tr("All locations")}</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}
          </select>
          <select name="tag" defaultValue={filter.tag} title={tr("Tag")}>
            <option value="">{tr("All tags")}</option>{tags.map((t) => <option key={t.id} value={t.id}>#{t.name}</option>)}
          </select>
          <select name="due" defaultValue={filter.due} title={tr("Due")}><option value="">{tr("Any due date")}</option><option value="overdue">{tr("Overdue")}</option></select>
          <noscript><button>{tr("Apply")}</button></noscript>
          {(sp.q || sp.category || sp.assignee || sp.location || sp.tag || sp.due || sp.status) && <Link className="btn ghost sm" href={href(base, {}, { view })}>{tr("Clear")}</Link>}
        </AutoForm>

        {view === "list" && (
          rows.length === 0 ? <div className="empty">{tr("No tasks match.")} {canEdit && tr("Use + New task, or drop a pin on a plan.")}</div> : (
            <table className="t">
              <thead><tr><th>#</th><th>{tr("Task")}</th><th>{tr("Status")}</th><th>{tr("Category")}</th><th>{tr("Assigned")}</th><th>{tr("Location")}</th><th>{tr("Tags")}</th><th>{tr("Start")}</th><th>{tr("Due")}</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="muted">{r.number}</td>
                    <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link>{r.sheet_id && <span className="muted small" title={tr("Pinned on a plan")}> 📍{r.sheet_number}</span>}</td>
                    <td><StatusBadge s={r.status} /></td>
                    <td>{r.category && <span className="chip cat" style={{ background: r.category_color ?? undefined }}>{tr(r.category)}</span>}</td>
                    <td>{r.assignee}</td>
                    <td className="muted small">{r.location_id ? locPath.get(r.location_id) : ""}</td>
                    <td>{(r.tags ?? []).map((g) => <span key={g} className="chip tag" style={{ marginRight: 3 }}>#{g}</span>)}</td>
                    <td>{dmy(r.start_date)}</td>
                    <td className={late(r) ? "overdue" : ""}>{dmy(r.end_date)}</td>
                    <td className="muted small" style={{ whiteSpace: "nowrap" }}>
                      {r.checks > 0 && <>✓ {r.checks_done}/{r.checks} </>}{r.photos > 0 && <>📷 {r.photos} </>}{r.messages > 0 && <>💬 {r.messages}</>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {view === "board" && (
          <Board projectId={p.id} canEdit={canEdit} tasks={rows.map((r) => ({
            id: r.id, number: r.number, title: r.title, status: r.status, category: r.category, category_color: r.category_color, assignee: r.assignee,
            end_date: r.end_date, overdue: late(r), pinned: !!r.sheet_id, checks: r.checks, checks_done: r.checks_done }))} />
        )}

        {view === "calendar" && <Calendar rows={rows} base={base} sp={sp} />}
        {view === "gantt" && scheduleItems.length > 0 && (
          <>
            <div className="row noprint" style={{ marginBottom: 10 }}>
              <Link className="btn ghost sm" href={`/projects/${p.id}/schedule`}>{tr("Open the Schedule")}</Link>
              <span className="muted small">{tr("The programme with your field tasks under their activities. Link a task to an activity on the task itself.")}</span>
            </div>
            <ScheduleChart projectId={p.id} canEdit={canEdit} view="gantt" weeks={3} zoom="fit" items={scheduleItems}
              tasks={rows.map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status, start: r.start_date, end: r.end_date, item: r.schedule_item_id }))} />
          </>
        )}
        {view === "gantt" && scheduleItems.length === 0 && canEdit && (
          <div className="row noprint" style={{ marginBottom: 10 }}>
            <Link className="btn ghost sm" href={`/projects/${p.id}/schedule`}>{tr("Open the Schedule")}</Link>
            <span className="muted small">{tr("This chart shows the field tasks. The programme, with phases and resources, is on the Schedule page.")}</span>
          </div>
        )}
        {view === "gantt" && scheduleItems.length === 0 && (
          <GanttChart head={tr("Task")} marks={marks} addMilestoneHref={canEdit ? `/projects/${p.id}/milestones?new=1` : undefined}
            empty={tr("Give tasks a start and due date and they appear here. Milestones show up too.")}
            rows={rows.filter((r) => r.start_date || r.end_date).map((r) => ({
              key: String(r.id), start: r.start_date, end: r.end_date, color: statusOf(r.status).color,
              label: <Link href={`${base}/${r.id}`} style={{ textDecoration: "none" }}><span className="muted">#{r.number}</span> {r.title}</Link>,
            }))} />
        )}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createTask} className="modal">
            <Hidden values={{ project_id: p.id, back: href(base, sp, { new: null }) }} />
            <h2>{tr("New task")}</h2>
            <TaskFields newTask projectId={p.id} cats={cats} locs={locs} people={people} />
            <div className="row" style={{ marginTop: 14 }}><button>{tr("Create task")}</button><Link className="btn ghost" href={href(base, sp, { new: null })}>{tr("Cancel")}</Link></div>
          </form>
        </div>
      )}
    </>
  );
}

async function Calendar({ rows, base, sp }: { rows: TaskRow[]; base: string; sp: SP }) {
  const { t: tr, tag } = await getT();
  const m = /^\d{4}-\d{2}$/.test(sv(sp, "m")) ? sv(sp, "m") : today().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = new Date(y, mo - 1, 1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const prev = iso(new Date(y, mo - 2, 1)).slice(0, 7), next = iso(new Date(y, mo, 1)).slice(0, 7);
  const byDay = new Map<string, TaskRow[]>();
  for (const r of rows) if (r.end_date) byDay.set(r.end_date, [...(byDay.get(r.end_date) ?? []), r]);
  const t0 = today();
  const noDate = rows.filter((r) => !r.end_date).length;
  return (
    <div className="stack">
      <div className="row">
        <Link className="btn ghost sm" href={href(base, sp, { m: prev })}>‹</Link>
        <b style={{ minWidth: 150, textAlign: "center" }}>{first.toLocaleDateString(tag, { month: "long", year: "numeric" })}</b>
        <Link className="btn ghost sm" href={href(base, sp, { m: next })}>›</Link>
        <Link className="btn ghost sm" href={href(base, sp, { m: null })}>{tr("Today")}</Link>
        <span className="muted small">{tr("Tasks appear on their due date")}{noDate > 0 && ` · ${tr("{n} without a due date not shown", { n: noDate })}`}</span>
      </div>
      <div className="cal">
        {Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(tag, { weekday: "short" })).map((d, i) => <div key={i} className="dow">{d}</div>)}
        {days.map((d) => {
          const key = iso(d);
          const list = byDay.get(key) ?? [];
          return (
            <div key={key} className={`day${d.getMonth() !== mo - 1 ? " off" : ""}${key === t0 ? " today" : ""}`}>
              <span className="dn">{d.getDate()}</span>
              {list.slice(0, 4).map((r) => (
                <Link key={r.id} href={`${base}/${r.id}`} className="ev" style={{ "--c": statusOf(r.status).color } as React.CSSProperties} title={r.title}>#{r.number} {r.title}</Link>
              ))}
              {list.length > 4 && <span className="muted small">{tr("+{n} more", { n: list.length - 4 })}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
