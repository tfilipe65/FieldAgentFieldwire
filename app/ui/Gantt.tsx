import Link from "next/link";
import { dmy, today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

export type GanttRow = {
  key: string; label: React.ReactNode; start: string | null; end: string | null; color: string;
  kind?: "bar" | "milestone" | "group"; done?: boolean; title?: string;
};
export type GanttMark = { key: string; date: string; color: string; name: string; done: boolean };

/** One Gantt chart for tasks and milestones: bars for dated rows, diamonds for milestones, dashed lines down the chart at each milestone date. */
export async function GanttChart({ rows, marks = [], head, empty, addMilestoneHref }: {
  rows: GanttRow[]; marks?: GanttMark[]; head: string; empty: string; addMilestoneHref?: string;
}) {
  // `head` and `empty` arrive already translated; this server component reads the language itself for the rest.
  const { t, tag } = await getT();
  const dated = rows.filter((r) => r.kind === "group" || r.start || r.end);
  const real = dated.filter((r) => r.kind !== "group");
  if (real.length === 0 && marks.length === 0) return <div className="empty">{empty}</div>;
  const DAY = 26, LABEL = 280;
  const d2n = (s: string) => Math.round(new Date(s + "T00:00:00").getTime() / 86400000);
  const all = [d2n(today()), ...marks.map((m) => d2n(m.date)), ...real.flatMap((r) => [d2n((r.start ?? r.end)!), d2n((r.end ?? r.start)!)])];
  const lo = Math.min(...all) - 2, hi = Math.max(...all) + 4;
  const span = hi - lo + 1;
  const cols = `${LABEL}px ${span * DAY}px`;
  const weeks: { label: string; at: number }[] = [];
  for (let n = lo; n <= hi; n++) {
    const dd = new Date(n * 86400000 + new Date().getTimezoneOffset() * 60000);
    if (dd.getDay() === 1 || n === lo) weeks.push({ label: dd.toLocaleDateString(tag, { day: "2-digit", month: "short" }), at: n - lo });
  }
  const todayX = (d2n(today()) - lo) * DAY + DAY / 2;
  const lines = marks.map((m) => (
    <div key={m.key} className="mline" style={{ left: (d2n(m.date) - lo) * DAY + DAY / 2, "--c": m.color } as React.CSSProperties} title={`${m.name} · ${dmy(m.date)}`} />
  ));
  const diamond = (date: string, color: string, done: boolean, title: string) => (
    <div className={`dia${done ? " done" : ""}`} style={{ left: (d2n(date) - lo) * DAY + DAY / 2 - 8, "--c": color } as React.CSSProperties} title={title} />
  );
  return (
    <div className="gantt">
      <div style={{ minWidth: LABEL + span * DAY }}>
        <div className="grow-row head" style={{ gridTemplateColumns: cols }}>
          <div className="lab head">{head}{addMilestoneHref && <Link href={addMilestoneHref} className="muted small" style={{ marginLeft: 8 }}>{t("+ milestone")}</Link>}</div>
          <div className="track" style={{ backgroundSize: `${DAY}px 100%`, height: 30 }}>
            {weeks.map((w) => <span key={w.at} style={{ position: "absolute", left: w.at * DAY + 3, top: 8 }}>{w.label}</span>)}
          </div>
        </div>
        {marks.length > 0 && rows.every((r) => r.kind !== "milestone") && (
          <div className="grow-row" style={{ gridTemplateColumns: cols, background: "#faf7ff" }}>
            <div className="lab" style={{ background: "#faf7ff", fontWeight: 600 }}>{t("◆ Milestones")}</div>
            <div className="track" style={{ backgroundSize: `${DAY}px 100%` }}>
              <div className="todayline" style={{ left: todayX }} />
              {lines}
              {marks.map((m) => <span key={m.key}>{diamond(m.date, m.color, m.done, m.done ? t("{name} · {date} (achieved)", { name: m.name, date: dmy(m.date) }) : `${m.name} · ${dmy(m.date)}`)}</span>)}
            </div>
          </div>
        )}
        {dated.map((r) => {
          if (r.kind === "group") {
            return (
              <div key={r.key} className="grow-row" style={{ gridTemplateColumns: cols, background: "#f6f8fa" }}>
                <div className="lab" style={{ background: "#f6f8fa", fontWeight: 700 }}>{r.label}</div>
                <div className="track" style={{ backgroundSize: `${DAY}px 100%` }}>{lines}</div>
              </div>
            );
          }
          const s = d2n((r.start ?? r.end)!), e = d2n((r.end ?? r.start)!);
          return (
            <div key={r.key} className="grow-row" style={{ gridTemplateColumns: cols }}>
              <div className="lab">{r.label}</div>
              <div className="track" style={{ backgroundSize: `${DAY}px 100%` }}>
                <div className="todayline" style={{ left: todayX }} />
                {lines}
                {r.kind === "milestone"
                  ? diamond((r.end ?? r.start)!, r.color, !!r.done, r.title ?? "")
                  : <div className="bar" style={{ left: (s - lo) * DAY + 2, width: Math.max(1, e - s + 1) * DAY - 4, "--c": r.color } as React.CSSProperties} title={r.title ?? `${dmy(r.start)} → ${dmy(r.end)}`} />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
