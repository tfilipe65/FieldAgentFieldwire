import Link from "next/link";
import { meetingBase } from "@/lib/meetings";
import { q } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { MEETING_SERIES, MEETING_STATUSES, optOf } from "@/lib/controls";
import { createMeeting } from "@/app/actions/meetings";
import { getT } from "@/lib/i18n/server";
import { ITEM_STATUSES } from "@/lib/controls";
import { Badge, OptBadge, Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";

type Row = { id: number; number: number; series_no: number | null; title: string; series: string | null; meeting_date: string; start_time: string | null; location: string | null; status: string; attendees: number; present: number; open_actions: number };

/** The meetings list of a project (pid) or of the company (pid = null). */
export async function MeetingList({ pid, canEdit, sp }: { pid: number | null; canEdit: boolean; sp: SP }) {
  const { t } = await getT();
  const view = ["upcoming", "past"].includes(sv(sp, "view")) ? sv(sp, "view") : "all";
  const series = sv(sp, "series");
  const t0 = today();
  const conds = ["m.project_id IS NOT DISTINCT FROM $1::int"]; const args: unknown[] = [pid];
  if (view === "upcoming") { args.push(t0); conds.push(`m.meeting_date >= $${args.length} AND m.status = 'scheduled'`); }
  if (view === "past") { args.push(t0); conds.push(`(m.meeting_date < $${args.length} OR m.status <> 'scheduled')`); }
  if (series) { args.push(series); conds.push(`m.series = $${args.length}`); }
  const rows = await q<Row>(
    `SELECT m.id, m.number, m.series_no, m.title, m.series, m.meeting_date, m.start_time, m.location, m.status,
       (SELECT count(*)::int FROM meeting_attendees a WHERE a.meeting_id = m.id) AS attendees,
       (SELECT count(*)::int FROM meeting_attendees a WHERE a.meeting_id = m.id AND a.present) AS present,
       (SELECT count(*)::int FROM meeting_items i WHERE i.meeting_id = m.id AND i.status <> 'closed') AS open_actions
     FROM meetings m WHERE ${conds.join(" AND ")} ORDER BY m.meeting_date ${view === "upcoming" ? "ASC" : "DESC"}, m.number DESC`, args);
  const used = (await q<{ series: string }>("SELECT DISTINCT series FROM meetings WHERE project_id IS NOT DISTINCT FROM $1::int AND series IS NOT NULL ORDER BY series", [pid])).map((r) => r.series);
  const seriesList = [...new Set([...MEETING_SERIES, ...used])];
  const base = meetingBase(pid);
  // company meetings: pick a project to see what every meeting, past and present, said about it
  const projectList = pid ? [] : await q<{ id: number; name: string }>("SELECT id, name FROM projects ORDER BY archived, lower(name)");
  const sel = pid ? 0 : Number(sv(sp, "project")) || 0;
  const selName = projectList.find((x) => x.id === sel)?.name;
  type H = { id: number; series_no: number | null; title: string; series: string | null; meeting_date: string; status: string; notes: string | null };
  const hist = sel ? await q<H>(
    `SELECT m.id, m.series_no, m.title, m.series, m.meeting_date, m.status, n.notes FROM meetings m
       LEFT JOIN meeting_project_notes n ON n.meeting_id = m.id AND n.project_id = $1
      WHERE m.project_id IS NULL AND (n.project_id IS NOT NULL OR EXISTS (SELECT 1 FROM meeting_items i WHERE i.meeting_id = m.id AND i.project_id = $1))
      ORDER BY m.meeting_date DESC, m.number DESC`, [sel]) : [];
  const histItems = sel ? await q<{ meeting_id: number; ref_no: number | null; topic: string; status: string; notes: string | null; due_date: string | null }>(
    `SELECT i.meeting_id, i.ref_no, i.topic, i.status, i.notes, i.due_date FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id
      WHERE m.project_id IS NULL AND i.project_id = $1 ORDER BY i.ref_no, i.id`, [sel]) : [];
  const openTotal = rows.reduce((a, r) => a + r.open_actions, 0);

  return (
    <>
      <div className="page-head">
        <h1>{pid ? t("Meetings") : t("Production meetings")}</h1><span className="muted">{t("{n} shown", { n: rows.length })} · {openTotal === 1 ? t("1 open item") : t("{n} open items", { n: openTotal })}</span>
        <div className="tabs">
          {[["all", t("All")], ["upcoming", t("Upcoming")], ["past", t("Past")]].map(([k, l]) => <Link key={k} href={href(base, sp, { view: k === "all" ? null : k })} className={view === k ? "on" : ""}>{l}</Link>)}
        </div>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })}>{t("+ New meeting")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        {!pid && (
          <form method="get" className="row noprint" style={{ marginBottom: 12 }}>
            <select name="project" defaultValue={sel || ""}><option value="">{t("All projects")}</option>{projectList.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <button className="ghost sm">{t("Show")}</button>
            {sel > 0 && <Link className="btn ghost sm" href={base}>{t("All meetings")}</Link>}
          </form>
        )}
        {sel > 0 && (
          <div className="stack" style={{ marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>{selName} <span className="muted small">{t("minutes of every meeting")}</span></h2>
            {hist.length === 0 && <div className="empty">{t("This project has not been on a meeting yet.")}</div>}
            {hist.map((h) => (
              <div key={h.id} className="card">
                <div className="spread"><Link href={`${base}/${h.id}#p${sel}`}><b>{h.series ? t(h.series) : h.title} #{h.series_no}</b></Link><span className="row"><span className="muted small">{dmy(h.meeting_date)}</span><OptBadge list={MEETING_STATUSES} k={h.status} /></span></div>
                {h.notes && <div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{h.notes}</div>}
                {histItems.filter((i) => i.meeting_id === h.id).map((i) => (
                  <div key={i.ref_no ?? i.topic} className="row" style={{ marginTop: 6, flexWrap: "nowrap", alignItems: "flex-start" }}>
                    <span className="muted small" style={{ minWidth: 34 }}>#{i.ref_no}</span>
                    <div className="grow">{i.topic}{i.notes && <div className="muted small" style={{ whiteSpace: "pre-wrap" }}>{i.notes}</div>}</div>
                    <OptBadge list={ITEM_STATUSES} k={i.status} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {used.length > 0 && !sel && (
          <div className="pillnav" style={{ marginBottom: 12 }}>
            <Link href={href(base, sp, { series: null })} className={series ? "" : "on"}>{t("All types")}</Link>
            {used.map((s) => <Link key={s} href={href(base, sp, { series: s })} className={series === s ? "on" : ""}>{t(s)}</Link>)}
          </div>
        )}
        {sel > 0 ? null : rows.length === 0 ? <div className="empty">{t("No meetings here.")} {canEdit && t("Schedule one, set an agenda, take minutes and track the actions.")}</div> : (
          <table className="t">
            <thead><tr><th>#</th><th>{t("Meeting")}</th><th>{t("Type")}</th><th>{t("Date")}</th><th>{t("Time")}</th><th>{t("Location")}</th><th>{t("Status")}</th><th className="n">{t("Attended")}</th><th className="n">{t("Open items")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.series_no ?? r.number}</td>
                  <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link></td>
                  <td className="small">{r.series ? t(r.series) : r.series}</td>
                  <td className={r.status === "scheduled" && r.meeting_date < t0 ? "overdue" : ""}>{dmy(r.meeting_date)}</td>
                  <td>{r.start_time}</td>
                  <td className="small">{r.location}</td>
                  <td><OptBadge list={MEETING_STATUSES} k={r.status} /></td>
                  <td className="n">{r.status === "held" ? `${r.present}/${r.attendees}` : r.attendees ? t("{n} invited", { n: r.attendees }) : ""}</td>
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
            <Hidden values={{ project_id: pid, agenda_project: sel || null }} />
            <h2>{t("New meeting")}</h2>
            {sel > 0 && <div className="muted small">{t("{name} will be on this meeting.", { name: selName ?? "" })}</div>}
            <div className="stack">
              <label className="f"><span>{t("Title")}</span><input name="title" required autoFocus placeholder={t("Site meeting 12")} /></label>
              <label className="f"><span>{t("Type")}</span>
                <select name="series" defaultValue={pid ? "Weekly site meeting" : "Production meeting"}>{seriesList.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select></label>
              <div className="fields">
                <label className="f"><span>{t("Date")}</span><input type="date" name="meeting_date" required defaultValue={today()} /></label>
                <label className="f"><span>{t("Start")}</span><input type="time" name="start_time" /></label>
                <label className="f"><span>{t("End")}</span><input type="time" name="end_time" /></label>
              </div>
              <label className="f"><span>{t("Location")}</span><input name="location" placeholder={t("Site office")} /></label>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" name="invite_team" defaultChecked /> {pid ? t("Invite the project team") : t("Invite everybody")}</label>
              <div className="row"><button>{t("Create meeting")}</button><Link className="btn ghost" href={href(base, sp, { new: null })}>{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
