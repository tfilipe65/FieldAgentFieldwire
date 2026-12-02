import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { assignable, categories, locations, tagsOf, taskRows, taskWhere, type TaskRow } from "@/lib/queries";
import { STATUSES, statusOf } from "@/lib/status";
import { dmy, iso, today } from "@/lib/fmt";
import { createTask } from "@/app/actions/tasks";
import { AutoForm } from "@/app/ui/AutoForm";
import { Flash, Hidden, StatusBadge, href, sv, type SP } from "@/app/ui/bits";
import { Board } from "./Board";
import { TaskFields } from "./TaskFields";

const VIEWS = [{ k: "list", l: "List" }, { k: "board", l: "Board" }, { k: "calendar", l: "Calendar" }, { k: "gantt", l: "Gantt" }];

export default async function Tasks({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { u, p, canEdit } = await projectPage(id);
  const view = VIEWS.some((v) => v.k === sv(sp, "view")) ? sv(sp, "view") : "list";
  const filter = { status: sv(sp, "status") || (view === "board" ? "all" : "open"), category: sv(sp, "category"), assignee: sv(sp, "assignee"), location: sv(sp, "location"), tag: sv(sp, "tag"), q: sv(sp, "q"), due: sv(sp, "due") };
  const { where, args } = await taskWhere(p.id, filter, u.uid);
  const [rows, cats, locs, people, tags] = await Promise.all([
    taskRows(where, args, view === "gantt" ? "COALESCE(t.start_date, t.end_date), t.number" : "t.number DESC"),
    categories(p.id), locations(p.id), assignable(p.id), tagsOf(p.id)]);
  const base = `/projects/${p.id}/tasks`;
  const locPath = new Map(locs.map((l) => [l.id, l.path]));
  const t0 = today();
  const late = (r: TaskRow) => !!r.end_date && r.end_date < t0 && ["p1", "p2", "p3"].includes(r.status);

  return (
    <>
      <div className="page-head">
        <h1>Tasks</h1>
        <span className="muted">{rows.length} shown</span>
        <div className="tabs">
          {VIEWS.map((v) => <Link key={v.k} href={href(base, sp, { view: v.k, new: null })} className={view === v.k ? "on" : ""}>{v.l}</Link>)}
        </div>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })}>+ New task</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} />
        <AutoForm className="filters">
          <input type="hidden" name="view" value={view} />
          <input className="search" type="search" name="q" defaultValue={filter.q} placeholder="Search tasks or #number" />
          <select name="status" defaultValue={filter.status} title="Status">
            <option value="open">Open (P1 P2 P3)</option><option value="all">All statuses</option>
            {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select name="category" defaultValue={filter.category} title="Category">
            <option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="none">No category</option>
          </select>
          <select name="assignee" defaultValue={filter.assignee} title="Assigned to">
            <option value="">Anyone</option><option value="me">Assigned to me</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">Unassigned</option>
          </select>
          <select name="location" defaultValue={filter.location} title="Location">
            <option value="">All locations</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}
          </select>
          <select name="tag" defaultValue={filter.tag} title="Tag">
            <option value="">All tags</option>{tags.map((t) => <option key={t.id} value={t.id}>#{t.name}</option>)}
          </select>
          <select name="due" defaultValue={filter.due} title="Due"><option value="">Any due date</option><option value="overdue">Overdue</option></select>
          <noscript><button>Apply</button></noscript>
          {(sp.q || sp.category || sp.assignee || sp.location || sp.tag || sp.due || sp.status) && <Link className="btn ghost sm" href={href(base, {}, { view })}>Clear</Link>}
        </AutoForm>

        {view === "list" && (
          rows.length === 0 ? <div className="empty">No tasks match. {canEdit && "Use + New task, or drop a pin on a plan."}</div> : (
            <table className="t">
              <thead><tr><th>#</th><th>Task</th><th>Status</th><th>Category</th><th>Assigned</th><th>Location</th><th>Tags</th><th>Start</th><th>Due</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="muted">{r.number}</td>
                    <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link>{r.sheet_id && <span className="muted small" title="Pinned on a plan"> 📍{r.sheet_number}</span>}</td>
                    <td><StatusBadge s={r.status} /></td>
                    <td>{r.category && <span className="chip cat" style={{ background: r.category_color ?? undefined }}>{r.category}</span>}</td>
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
        {view === "gantt" && <Gantt rows={rows} base={base} />}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createTask} className="modal">
            <Hidden values={{ project_id: p.id, back: href(base, sp, { new: null }) }} />
            <h2>New task</h2>
            <TaskFields newTask cats={cats} locs={locs} people={people} />
            <div className="row" style={{ marginTop: 14 }}><button>Create task</button><Link className="btn ghost" href={href(base, sp, { new: null })}>Cancel</Link></div>
          </form>
        </div>
      )}
    </>
  );
}

function Calendar({ rows, base, sp }: { rows: TaskRow[]; base: string; sp: SP }) {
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
        <b style={{ minWidth: 150, textAlign: "center" }}>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</b>
        <Link className="btn ghost sm" href={href(base, sp, { m: next })}>›</Link>
        <Link className="btn ghost sm" href={href(base, sp, { m: null })}>Today</Link>
        <span className="muted small">Tasks appear on their due date{noDate > 0 && ` · ${noDate} without a due date not shown`}</span>
      </div>
      <div className="cal">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="dow">{d}</div>)}
        {days.map((d) => {
          const key = iso(d);
          const list = byDay.get(key) ?? [];
          return (
            <div key={key} className={`day${d.getMonth() !== mo - 1 ? " off" : ""}${key === t0 ? " today" : ""}`}>
              <span className="dn">{d.getDate()}</span>
              {list.slice(0, 4).map((r) => (
                <Link key={r.id} href={`${base}/${r.id}`} className="ev" style={{ "--c": statusOf(r.status).color } as React.CSSProperties} title={r.title}>#{r.number} {r.title}</Link>
              ))}
              {list.length > 4 && <span className="muted small">+{list.length - 4} more</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Gantt({ rows, base }: { rows: TaskRow[]; base: string }) {
  const dated = rows.filter((r) => r.start_date || r.end_date);
  if (dated.length === 0) return <div className="empty">Give tasks a start and due date and they appear here.</div>;
  const DAY = 26, LABEL = 280;
  const d2n = (s: string) => Math.round(new Date(s + "T00:00:00").getTime() / 86400000);
  const lo = Math.min(...dated.map((r) => d2n((r.start_date ?? r.end_date)!)), d2n(today())) - 2;
  const hi = Math.max(...dated.map((r) => d2n((r.end_date ?? r.start_date)!)), d2n(today())) + 4;
  const span = hi - lo + 1;
  const cols = `${LABEL}px ${span * DAY}px`;
  const weeks: { label: string; at: number }[] = [];
  for (let n = lo; n <= hi; n++) {
    const dd = new Date(n * 86400000 + new Date().getTimezoneOffset() * 60000);
    if (dd.getDay() === 1 || n === lo) weeks.push({ label: dd.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }), at: n - lo });
  }
  const todayX = (d2n(today()) - lo) * DAY + DAY / 2;
  return (
    <div className="gantt">
      <div style={{ minWidth: LABEL + span * DAY }}>
        <div className="grow-row head" style={{ gridTemplateColumns: cols }}>
          <div className="lab head">Task</div>
          <div className="track" style={{ backgroundSize: `${DAY}px 100%`, height: 30 }}>
            {weeks.map((w) => <span key={w.at} style={{ position: "absolute", left: w.at * DAY + 3, top: 8 }}>{w.label}</span>)}
          </div>
        </div>
        {dated.map((r) => {
          const s = d2n((r.start_date ?? r.end_date)!), e = d2n((r.end_date ?? r.start_date)!);
          return (
            <div key={r.id} className="grow-row" style={{ gridTemplateColumns: cols }}>
              <div className="lab"><Link href={`${base}/${r.id}`} style={{ textDecoration: "none" }}><span className="muted">#{r.number}</span> {r.title}</Link></div>
              <div className="track" style={{ backgroundSize: `${DAY}px 100%` }}>
                <div className="todayline" style={{ left: todayX }} />
                <div className="bar" style={{ left: (s - lo) * DAY + 2, width: Math.max(1, e - s + 1) * DAY - 4, "--c": statusOf(r.status).color } as React.CSSProperties} title={`${dmy(r.start_date)} → ${dmy(r.end_date)}`} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
