import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { tradesOf } from "@/lib/records";
import { buildTree, spanDays, type Item, type Node } from "@/lib/schedule";
import { dmy, today } from "@/lib/fmt";
import { createScheduleItem, deleteScheduleItem, saveScheduleItem, setSchedulePercent } from "@/app/actions/schedule";
import { ScheduleChart, ZOOMS, type TaskBar } from "@/app/ui/ScheduleChart";
import { PrintButton } from "@/app/ui/PrintButton";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";
import { Flash, Hidden, sv, type SP } from "@/app/ui/bits";

const DAY = 86400000;
const ms = (d: string) => Date.parse(d + "T00:00:00Z");
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

export default async function Schedule({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const { t, tag } = await getT();
  const view = sv(sp, "view") === "lookahead" ? "lookahead" : "gantt";
  const weeks = Math.min(6, Math.max(1, Number(sv(sp, "weeks")) || 3));
  const zoom = ZOOMS.some(([k]) => k === sv(sp, "z")) ? sv(sp, "z") : "fit";
  const showTasks = sv(sp, "tasks") !== "0";
  const tasks = showTasks ? await q<TaskBar>(
    `SELECT id, number, title, status, start_date AS start, end_date AS "end", schedule_item_id AS item FROM tasks
     WHERE project_id = $1 AND (schedule_item_id IS NOT NULL OR start_date IS NOT NULL OR end_date IS NOT NULL) ORDER BY number`, [p.id]) : [];
  const items = await q<Item>(
    "SELECT id, parent_id, sort_order, name, start_date, finish_date, percent_complete, milestone, resource, notes FROM schedule_items WHERE project_id = $1", [p.id]);
  const trades = await tradesOf(p.id);
  const all = buildTree(items);
  const t0 = today();
  const late = (n: Node) => n.pct < 100 && !!n.finish && n.finish < t0;

  const monday = ms(t0) - ((new Date(ms(t0)).getUTCDay() + 6) % 7) * DAY;
  const winStart = monday, winEnd = monday + weeks * 7 * DAY - DAY;

  // numbers for the top cards
  const leaves = all.filter((n) => !n.summary);
  const weight = (n: Node) => (n.start && n.finish ? spanDays(n.start, n.finish) : 0);
  const totalW = leaves.reduce((a, n) => a + weight(n), 0);
  const overall = totalW ? Math.round(leaves.reduce((a, n) => a + weight(n) * n.pct, 0) / totalW) : 0;
  const behind = leaves.filter(late).length;

  const base = `/projects/${p.id}/schedule`;
  const keep = (extra: Record<string, string>) => {
    const u = new URLSearchParams();
    if (view === "lookahead") { u.set("view", "lookahead"); u.set("weeks", String(weeks)); } else if (zoom !== "fit") u.set("z", zoom);
    if (!showTasks) u.set("tasks", "0");
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    const s2 = u.toString();
    return s2 ? `${base}?${s2}` : base;
  };
  const editing = canEdit && sv(sp, "edit") ? items.find((x) => x.id === Number(sv(sp, "edit"))) : undefined;
  const adding = canEdit && sv(sp, "new") === "1";
  const presetParent = Number(sv(sp, "parent")) || null;

  const form = (x?: Item) => (
    <div className="fields">
      <label className="f wide"><span>{t("Task name")}</span><input name="name" required autoFocus={!x} defaultValue={x?.name} /></label>
      <label className="f"><span>{t("Start")}</span><input type="date" name="start_date" defaultValue={x?.start_date ?? (adding ? t0 : "")} /></label>
      <label className="f"><span>{t("Finish")}</span><input type="date" name="finish_date" defaultValue={x?.finish_date ?? ""} /></label>
      <label className="f"><span>{t("% complete")}</span><input name="percent_complete" inputMode="numeric" defaultValue={x?.percent_complete ?? 0} /></label>
      <label className="f"><span>{t("Resource")}</span><input name="resource" list="resources" defaultValue={x?.resource ?? ""} placeholder={t("Company or person")} /></label>
      <label className="f"><span>{t("Under phase")}</span>
        <select name="parent_id" defaultValue={x ? x.parent_id ?? "" : presetParent ?? ""}><option value="">—</option>
          {all.filter((o) => o.id !== x?.id).map((o) => <option key={o.id} value={o.id}>{"  ".repeat(o.level)}{o.wbs} {o.name}</option>)}</select></label>
      <label className="f"><span>{t("Order")}</span><input name="sort_order" inputMode="numeric" defaultValue={x?.sort_order ?? ""} placeholder={t("at the end")} /></label>
      <label className="f" style={{ justifyContent: "flex-end" }}><span className="row" style={{ gap: 4 }}><input type="checkbox" name="milestone" defaultChecked={x?.milestone} /> {t("Milestone")}</span></label>
      <label className="f wide"><span>{t("Notes")}</span><input name="notes" defaultValue={x?.notes ?? ""} /></label>
    </div>
  );

  return (
    <>
      <div className="page-head">
        <h1>{t("Schedule")}</h1><span className="muted">{t("The programme, task by task")}</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <PrintButton />
          {canEdit && <Link className="btn ghost" href={`${base}/import`}>{t("Import a programme")}</Link>}
          {canEdit && <Link className="btn" href={keep({ new: "1" })}>+ {t("Add task")}</Link>}
        </div>
      </div>
      <div className="main">
        <Flash sp={sp} />
        {sv(sp, "imported") && <div className="msg ok noprint">{t("Imported {n} tasks into the schedule.", { n: Number(sv(sp, "imported")) || 0 })}</div>}
        <div className="kpis">
          <div className="kpi" style={{ "--c": "#2f80ed" } as React.CSSProperties}><span className="muted small">{t("Tasks")}</span><b>{leaves.length}</b></div>
          <div className="kpi" style={{ "--c": "#2ba24c" } as React.CSSProperties}><span className="muted small">{t("Complete")}</span><b>{leaves.filter((n) => n.pct === 100).length}</b></div>
          <div className="kpi" style={{ "--c": "#e5484d" } as React.CSSProperties}><span className="muted small">{t("Behind schedule")}</span><b className={behind ? "overdue" : ""}>{behind}</b></div>
          <div className="kpi" style={{ "--c": "#8e4ec6" } as React.CSSProperties}><span className="muted small">{t("Overall progress")}</span><b>{overall}%</b><span className="muted small">{t("duration-weighted")}</span></div>
          <div className="kpi" style={{ "--c": "#f5a524" } as React.CSSProperties}><span className="muted small">{t("Milestones")}</span><b>{leaves.filter((n) => n.milestone).length}</b></div>
        </div>

        <div className="row noprint" style={{ margin: "4px 0 10px" }}>
          <div className="tabs" style={{ marginLeft: 0 }}>
            <Link href={base} className={view === "gantt" ? "on" : ""}>{t("Gantt (full schedule)")}</Link>
            <Link href={`${base}?view=lookahead&weeks=${weeks}`} className={view === "lookahead" ? "on" : ""}>{t("Lookahead")}</Link>
          </div>
          <Link className={`btn ghost sm${showTasks ? " on" : ""}`} style={{ marginLeft: "auto" }} href={(() => { const u = new URLSearchParams(); if (view === "lookahead") { u.set("view", "lookahead"); u.set("weeks", String(weeks)); } else if (zoom !== "fit") u.set("z", zoom); if (showTasks) u.set("tasks", "0"); const s2 = u.toString(); return s2 ? `${base}?${s2}` : base; })()}>{t("Show field tasks")}</Link>
          {view === "gantt" && (
            <span className="row" style={{ gap: 4 }}>
              <span className="muted small">{t("Zoom")}</span>
              {ZOOMS.map(([k, label]) => <Link key={k} className={`btn ghost sm${zoom === k ? " on" : ""}`} href={k === "fit" ? base : `${base}?z=${k}`}>{t(label)}</Link>)}
            </span>
          )}
          {view === "lookahead" && (
            <span className="row" style={{ gap: 4 }}>
              {[1, 2, 3, 4, 5, 6].map((w) => <Link key={w} className={`btn ghost sm${weeks === w ? " on" : ""}`} href={`${base}?view=lookahead&weeks=${w}`}>{w === 1 ? t("1 week") : t("{n} weeks", { n: w })}</Link>)}
            </span>
          )}
        </div>
        {view === "lookahead" && <p className="muted small" style={{ marginTop: 0 }}>{t("Unfinished tasks active between {from} and {to}.", { from: dmy(iso(winStart)), to: dmy(iso(winEnd)) })}</p>}

        {all.length === 0 && tasks.length === 0 ? (
          <div className="empty">
            {t("No schedule yet.")} {canEdit && <>{t("Add the first task, or")} <Link href={`${base}/import`}>{t("import your programme from Excel or MS Project")}</Link>.</>}
          </div>
        ) : (
          <ScheduleChart projectId={p.id} canEdit={canEdit} view={view} weeks={weeks} zoom={zoom} items={items} tasks={tasks} editHref={canEdit ? (iid) => keep({ edit: String(iid) }) : undefined} />
        )}
        <p className="muted small noprint">{t("Blue fill = % complete · green = done · red = finish date passed and not complete · orange line = today · dark bar = a phase.")}</p>
      </div>

      {canEdit && (adding || editing) && (
        <div className="modal-bg">
          <div className="modal">
            <datalist id="resources">{trades.map((x) => <option key={x.id} value={x.company ?? x.name} />)}</datalist>
            <form action={editing ? saveScheduleItem : createScheduleItem}>
              <Hidden values={{ project_id: p.id, id: editing?.id }} />
              <h2 style={{ marginTop: 0 }}>{editing ? t("Edit task") : t("Add a task to the schedule")}</h2>
              {form(editing)}
              <div className="muted small" style={{ marginTop: 8 }}>{t("A task with sub-tasks is a phase: its dates and progress are worked out from the tasks under it.")}</div>
              <div className="row" style={{ marginTop: 12 }}>
                <button>{t("Save")}</button>
                <Link className="btn ghost" href={keep({})}>{t("Cancel")}</Link>
                {editing && <Link className="btn ghost" href={keep({ new: "1", parent: String(editing.id) })}>{t("Add a sub-task")}</Link>}
                {editing && <ConfirmButton className="link muted small" message={t("Delete this task? Its sub-tasks stay, at the top level.")} formAction={deleteScheduleItem}>{t("Delete task")}</ConfirmButton>}
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
