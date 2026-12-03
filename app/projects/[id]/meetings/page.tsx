import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { MEETING_SERIES, MEETING_STATUSES, optOf } from "@/lib/controls";
import { createMeeting } from "@/app/actions/meetings";
import { Badge, OptBadge, Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";

type Row = { id: number; number: number; title: string; series: string | null; meeting_date: string; start_time: string | null; location: string | null; status: string; attendees: number; present: number; open_actions: number };

export default async function Meetings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const view = ["upcoming", "past"].includes(sv(sp, "view")) ? sv(sp, "view") : "all";
  const series = sv(sp, "series");
  const t0 = today();
  const conds = ["m.project_id = $1"]; const args: unknown[] = [p.id];
  if (view === "upcoming") { args.push(t0); conds.push(`m.meeting_date >= $${args.length} AND m.status = 'scheduled'`); }
  if (view === "past") { args.push(t0); conds.push(`(m.meeting_date < $${args.length} OR m.status <> 'scheduled')`); }
  if (series) { args.push(series); conds.push(`m.series = $${args.length}`); }
  const rows = await q<Row>(
    `SELECT m.id, m.number, m.title, m.series, m.meeting_date, m.start_time, m.location, m.status,
       (SELECT count(*)::int FROM meeting_attendees a WHERE a.meeting_id = m.id) AS attendees,
       (SELECT count(*)::int FROM meeting_attendees a WHERE a.meeting_id = m.id AND a.present) AS present,
       (SELECT count(*)::int FROM meeting_items i WHERE i.meeting_id = m.id AND i.kind = 'action' AND NOT i.done AND NOT i.carried) AS open_actions
     FROM meetings m WHERE ${conds.join(" AND ")} ORDER BY m.meeting_date ${view === "upcoming" ? "ASC" : "DESC"}, m.number DESC`, args);
  const used = (await q<{ series: string }>("SELECT DISTINCT series FROM meetings WHERE project_id = $1 AND series IS NOT NULL ORDER BY series", [p.id])).map((r) => r.series);
  const seriesList = [...new Set([...MEETING_SERIES, ...used])];
  const base = `/projects/${p.id}/meetings`;
  const openTotal = rows.reduce((a, r) => a + r.open_actions, 0);

  return (
    <>
      <div className="page-head">
        <h1>Meetings</h1><span className="muted">{rows.length} shown · {openTotal} open action{openTotal === 1 ? "" : "s"}</span>
        <div className="tabs">
          {[["all", "All"], ["upcoming", "Upcoming"], ["past", "Past"]].map(([k, l]) => <Link key={k} href={href(base, sp, { view: k === "all" ? null : k })} className={view === k ? "on" : ""}>{l}</Link>)}
        </div>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })}>+ New meeting</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        {used.length > 0 && (
          <div className="pillnav" style={{ marginBottom: 12 }}>
            <Link href={href(base, sp, { series: null })} className={series ? "" : "on"}>All types</Link>
            {used.map((s) => <Link key={s} href={href(base, sp, { series: s })} className={series === s ? "on" : ""}>{s}</Link>)}
          </div>
        )}
        {rows.length === 0 ? <div className="empty">No meetings here. {canEdit && "Schedule one, set an agenda, take minutes and track the actions."}</div> : (
          <table className="t">
            <thead><tr><th>#</th><th>Meeting</th><th>Type</th><th>Date</th><th>Time</th><th>Location</th><th>Status</th><th className="n">Attended</th><th className="n">Open actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.number}</td>
                  <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link></td>
                  <td className="small">{r.series}</td>
                  <td className={r.status === "scheduled" && r.meeting_date < t0 ? "overdue" : ""}>{dmy(r.meeting_date)}</td>
                  <td>{r.start_time}</td>
                  <td className="small">{r.location}</td>
                  <td><OptBadge list={MEETING_STATUSES} k={r.status} /></td>
                  <td className="n">{r.status === "held" ? `${r.present}/${r.attendees}` : r.attendees ? `${r.attendees} invited` : ""}</td>
                  <td className="n">{r.open_actions > 0 ? <b>{r.open_actions}</b> : <span className="muted">0</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createMeeting} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>New meeting</h2>
            <div className="stack">
              <label className="f"><span>Title</span><input name="title" required autoFocus placeholder="Site meeting 12" /></label>
              <label className="f"><span>Type</span>
                <select name="series" defaultValue="Weekly site meeting">{seriesList.map((s) => <option key={s}>{s}</option>)}</select></label>
              <div className="fields">
                <label className="f"><span>Date</span><input type="date" name="meeting_date" required defaultValue={today()} /></label>
                <label className="f"><span>Start</span><input type="time" name="start_time" /></label>
                <label className="f"><span>End</span><input type="time" name="end_time" /></label>
              </div>
              <label className="f"><span>Location</span><input name="location" placeholder="Site office" /></label>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" name="invite_team" defaultChecked /> Invite the project team</label>
              <div className="row"><button>Create meeting</button><Link className="btn ghost" href={href(base, sp, { new: null })}>Cancel</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
