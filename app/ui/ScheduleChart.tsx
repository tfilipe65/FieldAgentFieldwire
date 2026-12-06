import Link from "next/link";
import { buildTree, type Item, type Node } from "@/lib/schedule";
import { dmy, today } from "@/lib/fmt";
import { statusOf } from "@/lib/status";
import { setSchedulePercent } from "@/app/actions/schedule";
import { getT } from "@/lib/i18n/server";
import { Hidden } from "@/app/ui/bits";

const DAY = 86400000;
const ms = (d: string) => Date.parse(d + "T00:00:00Z");
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
export const ZOOMS = [["fit", "Fit"], ["m", "Months"], ["w", "Weeks"], ["d", "Days"]] as const;
const PX: Record<string, number> = { m: 3.5, w: 9, d: 22 };
const DONE = ["completed", "verified"];

/** A field task, drawn under the schedule activity it belongs to. */
export type TaskBar = { id: number; number: number; title: string; status: string; start: string | null; end: string | null; item: number | null };

type Row = { kind: "item"; n: Node } | { kind: "task"; tk: TaskBar; level: number } | { kind: "group"; label: string };

/** The Gantt chart of the schedule (phases, activities, milestones) with the field tasks under their activities. Used by the Schedule page and the Tasks page. */
export async function ScheduleChart({ projectId, canEdit, view, weeks, zoom, items, tasks, editHref }: {
  projectId: number; canEdit: boolean; view: "gantt" | "lookahead"; weeks: number; zoom: string; items: Item[]; tasks: TaskBar[]; editHref?: (id: number) => string;
}) {
  const { t, tag } = await getT();
  const all = buildTree(items);
  const t0 = today();
  const late = (n: Node) => n.pct < 100 && !!n.finish && n.finish < t0;

  // the time window: the whole programme, or the coming weeks from this Monday
  const monday = ms(t0) - ((new Date(ms(t0)).getUTCDay() + 6) % 7) * DAY;
  const starts = [...all.filter((n) => n.start && n.finish).map((n) => n.start!), ...tasks.filter((x) => x.start || x.end).map((x) => (x.start ?? x.end)!)];
  const ends = [...all.filter((n) => n.start && n.finish).map((n) => n.finish!), ...tasks.filter((x) => x.start || x.end).map((x) => (x.end ?? x.start)!)];
  const winStart = view === "lookahead" ? monday : starts.length ? Math.min(...starts.map(ms)) - 2 * DAY : ms(t0);
  const winEnd = view === "lookahead" ? monday + weeks * 7 * DAY - DAY : ends.length ? Math.max(...ends.map(ms)) + 3 * DAY : ms(t0) + 30 * DAY;
  const span = Math.max(DAY, winEnd - winStart + DAY);
  const pos = (d: string) => ((ms(d) - winStart) / span) * 100;
  const chartMin = view === "lookahead" ? 480 : zoom === "fit" ? 560 : Math.max(560, Math.round((span / DAY) * PX[zoom]));
  const todayPos = pos(t0);

  // tasks by activity; tasks with no activity go in a group at the end
  const ids = new Set(all.map((n) => n.id));
  const under = new Map<number, TaskBar[]>(), loose: TaskBar[] = [];
  for (const tk of [...tasks].sort((a, b) => (a.start ?? a.end ?? "9").localeCompare(b.start ?? b.end ?? "9") || a.number - b.number)) {
    if (tk.item && ids.has(tk.item)) under.set(tk.item, [...(under.get(tk.item) ?? []), tk]);
    else if (tk.start || tk.end) loose.push(tk);
  }
  const active = (tk: TaskBar) => !DONE.includes(tk.status) && !!(tk.start || tk.end) && ms((tk.end ?? tk.start)!) >= winStart && ms((tk.start ?? tk.end)!) <= winEnd;

  let rows: Row[] = [];
  if (view === "gantt") {
    for (const n of all) { rows.push({ kind: "item", n }); for (const tk of under.get(n.id) ?? []) rows.push({ kind: "task", tk, level: n.level + 1 }); }
    if (loose.length) { rows.push({ kind: "group", label: t("Tasks not linked to the schedule") }); for (const tk of loose) rows.push({ kind: "task", tk, level: 0 }); }
  } else {
    // the lookahead: unfinished activities and tasks active in the window, each under its phase heading
    const hit = new Set(all.filter((n) => !n.summary && n.finish && n.start && ms(n.finish) >= winStart && ms(n.start) <= winEnd && n.pct < 100).map((n) => n.id));
    for (const [item, list] of under) if (list.some(active)) hit.add(item);
    const keep = new Set<number>(hit);
    all.forEach((n, i) => { if (!n.summary) return; for (let j = i + 1; j < all.length && all[j].level > n.level; j++) if (hit.has(all[j].id)) { keep.add(n.id); break; } });
    for (const n of all) if (keep.has(n.id)) { rows.push({ kind: "item", n }); for (const tk of (under.get(n.id) ?? []).filter(active)) rows.push({ kind: "task", tk, level: n.level + 1 }); }
    const looseNow = loose.filter(active);
    if (looseNow.length) { rows.push({ kind: "group", label: t("Tasks not linked to the schedule") }); for (const tk of looseNow) rows.push({ kind: "task", tk, level: 0 }); }
  }

  // month lines (and week lines when zoomed in), as one background shared by every row
  const lines: { at: number; strong: boolean }[] = [];
  for (let d = new Date(winStart); d.getTime() <= winEnd; d = new Date(d.getTime() + DAY)) {
    const strong = d.getUTCDate() === 1, weekly = d.getUTCDay() === 1 && (view === "lookahead" || zoom === "w" || zoom === "d");
    if (d.getTime() > winStart && (strong || weekly)) lines.push({ at: ((d.getTime() - winStart) / span) * 100, strong });
  }
  const labels: { at: number; text: string }[] = [];
  if (view === "lookahead") for (let w = 0; w < weeks; w++) labels.push({ at: ((monday + w * 7 * DAY - winStart) / span) * 100, text: t("w/c {date}", { date: dmy(iso(monday + w * 7 * DAY)).slice(0, 5) }) });
  else for (let d = new Date(winStart); d.getTime() <= winEnd; d = new Date(d.getTime() + DAY))
    if (d.getUTCDate() === 1 || d.getTime() === winStart) labels.push({ at: ((d.getTime() - winStart) / span) * 100, text: d.toLocaleDateString(tag, { month: "short", timeZone: "UTC" }).replace(".", "") + (d.getUTCMonth() === 0 || d.getTime() === winStart ? " " + d.getUTCFullYear() : "") });
  const grid = lines.map((l) => `linear-gradient(${l.strong ? "#cfd7e1" : "#e9edf2"},${l.strong ? "#cfd7e1" : "#e9edf2"}) ${l.at.toFixed(3)}% 0/1px 100% no-repeat`).join(",") || "none";
  const todayLine = todayPos >= 0 && todayPos <= 100 ? <span className="stoday" style={{ left: `${todayPos}%` }} title={t("Today")} /> : null;

  return (
    <div className="sch" style={{ "--grid": grid, "--chartmin": `${chartMin}px` } as React.CSSProperties}>
      <div className="sch-in">
        <div className="sch-row sch-head">
          <div className="sch-left">
            <span className="c-wbs">WBS</span><span className="c-name">{t("Task")}</span><span className="c-res">{t("Resource")}</span><span className="c-dates">{t("Start")} – {t("Finish")}</span><span className="c-pct">%</span>
          </div>
          <div className="sch-chart">{labels.map((l, i) => <span key={i} className="sch-mark" style={{ left: `${l.at}%` }}>{l.text}</span>)}</div>
        </div>
        {rows.map((r, i) => {
          if (r.kind === "group") return <div key={`g${i}`} className="sch-row ph"><div className="sch-left"><span className="c-wbs" /><span className="c-name">{r.label}</span></div><div className="sch-chart">{todayLine}</div></div>;
          if (r.kind === "task") {
            const { tk } = r, s = statusOf(tk.status), a = tk.start ?? tk.end, b = tk.end ?? tk.start;
            const left = a ? Math.max(0, pos(a)) : 0, right = b ? Math.min(100, pos(iso(ms(b) + DAY))) : 0;
            return (
              <div key={`t${tk.id}`} className="sch-row tk">
                <div className="sch-left">
                  <span className="c-wbs muted">#{tk.number}</span>
                  <span className="c-name" style={{ paddingLeft: r.level * 14 }} title={tk.title}><Link href={`/projects/${projectId}/tasks/${tk.id}`}>{tk.title}</Link></span>
                  <span className="c-res" />
                  <span className="c-dates small">{a && b ? (a === b ? short(a) : `${short(a)} – ${short(b)}`) : ""}</span>
                  <span className="c-pct"><i className="sdot" style={{ background: s.color }} title={t(s.label)} /></span>
                </div>
                <div className="sch-chart">
                  {a && b && <span className="sbar task" style={{ left: `${left}%`, width: `${Math.max(0.6, right - left)}%`, "--c": s.color } as React.CSSProperties} title={`#${tk.number} ${tk.title} · ${t(s.label)}`} />}
                  {todayLine}
                </div>
              </div>
            );
          }
          const n = r.n;
          const left = n.start ? Math.max(0, pos(n.start)) : 0, right = n.finish ? Math.min(100, pos(iso(ms(n.finish) + DAY))) : 0;
          const lateRow = late(n), doneRow = n.pct >= 100;
          return (
            <div key={n.id} className={`sch-row${n.summary ? " ph" : ""}`}>
              <div className="sch-left">
                <span className="c-wbs muted">{n.wbs}</span>
                <span className="c-name" style={{ paddingLeft: n.level * 14 }} title={n.name}>
                  {editHref ? <Link href={editHref(n.id)}>{n.milestone ? "◆ " : ""}{n.name}</Link> : <>{n.milestone ? "◆ " : ""}{n.name}</>}
                </span>
                <span className="c-res small" title={n.resource ?? ""}>{n.resource}</span>
                <span className={`c-dates small${lateRow ? " overdue" : ""}`}>{n.start && n.finish ? (n.milestone || n.start === n.finish ? short(n.start) : `${short(n.start)} – ${short(n.finish)}`) : ""}</span>
                <span className="c-pct">
                  {canEdit && !n.summary ? (
                    <form action={setSchedulePercent} className="row noprint" style={{ gap: 2, flexWrap: "nowrap" }}>
                      <Hidden values={{ project_id: projectId, id: n.id }} />
                      <input name="percent_complete" inputMode="numeric" maxLength={3} defaultValue={n.pct} key={n.pct} aria-label="%" />
                      <button className="pctok" title={t("Save % complete")}>✓</button>
                    </form>
                  ) : <span className="small muted">{n.pct}%</span>}
                </span>
              </div>
              <div className="sch-chart">
                {n.start && n.finish && (n.milestone ? (
                  <span className={`sdia${doneRow ? " done" : ""}`} style={{ left: `${left}%` }} title={`${n.name} · ${dmy(n.start)}`} />
                ) : n.summary ? (
                  <span className="sbar ph" style={{ left: `${left}%`, width: `${Math.max(0.6, right - left)}%`, "--p": `${n.pct}%` } as React.CSSProperties} title={`${n.name} · ${dmy(n.start)} – ${dmy(n.finish)} · ${n.pct}%`} />
                ) : (
                  <span className={`sbar${doneRow ? " done" : lateRow ? " late" : ""}`}
                    style={{ left: `${left}%`, width: `${Math.max(0.6, right - left)}%`, "--p": `${n.pct}%` } as React.CSSProperties}
                    title={`${n.name} · ${dmy(n.start)} – ${dmy(n.finish)} · ${n.pct}%`} />
                ))}
                {todayLine}
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <div className="sch-row"><div className="sch-left"><span className="c-name muted">{t("Nothing scheduled in this window.")}</span></div><div className="sch-chart" /></div>}
      </div>
    </div>
  );
}
