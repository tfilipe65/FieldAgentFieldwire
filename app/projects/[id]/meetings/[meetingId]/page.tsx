import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignable } from "@/lib/queries";
import { dmy, today } from "@/lib/fmt";
import { MEETING_SERIES, MEETING_STATUSES, optOf } from "@/lib/controls";
import { addAttendee, addItem, deleteItem, deleteMeeting, nextMeeting, removeAttendee, saveAttendance, saveItem, saveMeeting, toggleItem } from "@/app/actions/meetings";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Avatar, Badge, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";

type Meeting = { id: number; number: number; title: string; series: string | null; meeting_date: string; start_time: string | null; end_time: string | null; location: string | null; status: string; notes: string | null; creator: string | null };
type Att = { id: number; user_id: number | null; name: string; company: string | null; present: boolean };
type Item = { id: number; kind: "agenda" | "action"; topic: string; notes: string | null; assignee_id: number | null; assignee: string | null; due_date: string | null; done: boolean; carried: boolean; from_no: number | null };

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string; meetingId: string }>; searchParams: Promise<SP> }) {
  const { id, meetingId } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const mid = Number(meetingId);
  const m = Number.isInteger(mid) ? await q1<Meeting>("SELECT m.*, u.name AS creator FROM meetings m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = $1 AND m.project_id = $2", [mid, p.id]) : null;
  if (!m) notFound();
  const [atts, items, people] = await Promise.all([
    q<Att>("SELECT id, user_id, name, company, present FROM meeting_attendees WHERE meeting_id = $1 ORDER BY name", [m.id]),
    q<Item>("SELECT i.id, i.kind, i.topic, i.notes, i.assignee_id, u.name AS assignee, i.due_date, i.done, i.carried, (SELECT x.number FROM meetings x WHERE x.id = i.carried_from) AS from_no FROM meeting_items i LEFT JOIN users u ON u.id = i.assignee_id WHERE i.meeting_id = $1 ORDER BY i.id", [m.id]),
    assignable(p.id)]);
  const base = `/projects/${p.id}/meetings`;
  const agenda = items.filter((i) => i.kind === "agenda"), actions = items.filter((i) => i.kind === "action");
  const t0 = today();
  const invitable = people.filter((x) => !atts.some((a) => a.user_id === x.id));
  const seriesList = [...new Set([...MEETING_SERIES, ...(m.series ? [m.series] : [])])];

  const assignee = (cur?: number | null) => (
    <select name="assignee_id" defaultValue={cur ?? ""}><option value="">Unassigned</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  );

  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ Meetings</Link>
        <h1><span className="muted">#{m.number}</span> {m.title}</h1>
        <OptBadge list={MEETING_STATUSES} k={m.status} />
        <span className="muted">{dmy(m.meeting_date)}{m.start_time && ` · ${m.start_time}${m.end_time ? `–${m.end_time}` : ""}`}{m.location && ` · ${m.location}`}</span>
        {canEdit && (
          <div className="row" style={{ marginLeft: "auto" }}>
            <form action={nextMeeting}><Hidden values={{ project_id: p.id, id: m.id }} /><button className="ghost" title="A week later, same people, unfinished items carried over">Create next meeting</button></form>
          </div>
        )}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            <div className="card" id="agenda">
              <h2>Agenda and minutes</h2>
              {agenda.length === 0 && <div className="muted">No agenda items yet.</div>}
              {agenda.map((i, n) => (
                <div key={i.id} className={`item${i.done || i.carried ? " done" : ""}`}>
                  <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                    {canEdit ? (
                      <form action={toggleItem}><Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "agenda" }} /><button className="ghost sm" title={i.done ? "Concluded. Click to mark unfinished" : "Unfinished: it will be loaded into the next meeting. Click to mark concluded"} style={{ width: 28, padding: "3px 0", justifyContent: "center" }}>{i.done ? "✓" : "○"}</button></form>
                    ) : <span>{i.done ? "✓" : "○"}</span>}
                    <div className="grow">
                      <div><b>{n + 1}. {i.topic}</b></div>
                      <div className="muted small">
                        {i.done ? "Concluded" : i.carried ? "Unfinished · carried to the next meeting" : "Unfinished · will be loaded into the next meeting"}
                        {i.from_no != null && <> · carried from meeting #{i.from_no}</>}
                      </div>
                    </div>
                  </div>
                  {i.notes && <div style={{ whiteSpace: "pre-wrap", marginLeft: 38 }}>{i.notes}</div>}
                  {canEdit && (
                    <details className="edit" style={{ marginLeft: 38 }}>
                      <summary>Edit / take minutes</summary>
                      <form action={saveItem} className="stack">
                        <Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "agenda" }} />
                        <input name="topic" defaultValue={i.topic} required />
                        <textarea name="notes" rows={3} defaultValue={i.notes ?? ""} placeholder="Discussion, decisions" />
                        <div className="row"><button className="sm">Save</button></div>
                      </form>
                      <form action={deleteItem} style={{ marginTop: 6 }}><Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "agenda" }} /><button className="link muted small">remove item</button></form>
                    </details>
                  )}
                </div>
              ))}
              {canEdit && (
                <form action={addItem} className="row" style={{ marginTop: 12 }}>
                  <Hidden values={{ project_id: p.id, id: m.id, kind: "agenda" }} />
                  <input name="topic" placeholder="Add agenda item" required style={{ flex: 1, minWidth: 200 }} /><button className="ghost">Add</button>
                </form>
              )}
            </div>

            <div className="card" id="action">
              <h2>Action items</h2>
              {actions.length === 0 && <div className="muted">No action items yet.</div>}
              {actions.map((i) => (
                <div key={i.id} className={`item${i.done || i.carried ? " done" : ""}`}>
                  <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                    {canEdit ? (
                      <form action={toggleItem}><Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "action" }} /><button className="ghost sm" title={i.done ? "Done. Click to mark unfinished" : "Unfinished: it will be loaded into the next meeting. Click to mark done"} style={{ width: 28, padding: "3px 0", justifyContent: "center" }}>{i.done ? "✓" : "○"}</button></form>
                    ) : <span>{i.done ? "✓" : "○"}</span>}
                    <div className="grow">
                      <div className="topic">{i.topic}</div>
                      <div className="muted small">
                        {i.assignee ? <span className="ball"><Avatar name={i.assignee} />{i.assignee}</span> : "Unassigned"}
                        {i.due_date && <> · due <span className={!i.done && !i.carried && i.due_date < t0 ? "overdue" : ""}>{dmy(i.due_date)}</span></>}
                        {i.carried && " · unfinished, carried to the next meeting"}
                        {i.from_no != null && <> · carried from meeting #{i.from_no}</>}
                      </div>
                    </div>
                  </div>
                  {canEdit && (
                    <details className="edit" style={{ marginLeft: 38 }}>
                      <summary>Edit</summary>
                      <form action={saveItem} className="stack">
                        <Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "action" }} />
                        <input name="topic" defaultValue={i.topic} required />
                        <div className="row">{assignee(i.assignee_id)}<input type="date" name="due_date" defaultValue={i.due_date ?? ""} /></div>
                        <textarea name="notes" rows={2} defaultValue={i.notes ?? ""} placeholder="Notes" />
                        <div className="row"><button className="sm">Save</button></div>
                      </form>
                      <form action={deleteItem} style={{ marginTop: 6 }}><Hidden values={{ project_id: p.id, id: m.id, item: i.id, kind: "action" }} /><button className="link muted small">remove action</button></form>
                    </details>
                  )}
                </div>
              ))}
              {canEdit && (
                <form action={addItem} className="row" style={{ marginTop: 12 }}>
                  <Hidden values={{ project_id: p.id, id: m.id, kind: "action" }} />
                  <input name="topic" placeholder="Add action item" required style={{ flex: 1, minWidth: 200 }} />
                  {assignee()}<input type="date" name="due_date" /><button className="ghost">Add</button>
                </form>
              )}
            </div>

            <div className="card">
              <h2>General notes</h2>
              {canEdit ? (
                <form action={saveMeeting} className="stack">
                  <Hidden values={{ project_id: p.id, id: m.id }} />
                  <div className="fields">
                    <label className="f wide"><span>Title</span><input name="title" required defaultValue={m.title} /></label>
                    <label className="f"><span>Type</span><select name="series" defaultValue={m.series ?? ""}><option value="">—</option>{seriesList.map((s) => <option key={s}>{s}</option>)}</select></label>
                    <label className="f"><span>Status</span><select name="status" defaultValue={m.status}>{MEETING_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
                    <label className="f"><span>Date</span><input type="date" name="meeting_date" required defaultValue={m.meeting_date} /></label>
                    <label className="f"><span>Start</span><input type="time" name="start_time" defaultValue={m.start_time ?? ""} /></label>
                    <label className="f"><span>End</span><input type="time" name="end_time" defaultValue={m.end_time ?? ""} /></label>
                    <label className="f"><span>Location</span><input name="location" defaultValue={m.location ?? ""} /></label>
                    <label className="f wide"><span>Minutes / summary</span><textarea name="notes" rows={4} defaultValue={m.notes ?? ""} /></label>
                  </div>
                  <div><button>Save meeting</button></div>
                </form>
              ) : <div style={{ whiteSpace: "pre-wrap" }}>{m.notes || <span className="muted">No notes.</span>}</div>}
            </div>
          </div>

          <div className="stack">
            <div className="card" id="attendees">
              <h2>Attendees <span className="muted small">{atts.filter((a) => a.present).length}/{atts.length} present</span></h2>
              {atts.length === 0 && <div className="muted">Nobody invited yet.</div>}
              {atts.length > 0 && (
                <form action={saveAttendance}>
                  <Hidden values={{ project_id: p.id, id: m.id }} />
                  <div className="stack" style={{ gap: 6 }}>
                    {atts.map((a) => (
                      <label key={a.id} className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                        <input type="checkbox" name="present" value={a.id} defaultChecked={a.present} disabled={!canEdit} />
                        <span className="grow">{a.name}{a.company && <span className="muted small"> · {a.company}</span>}</span>
                      </label>
                    ))}
                  </div>
                  {canEdit && <div style={{ marginTop: 10 }}><button className="ghost sm">Save attendance</button></div>}
                </form>
              )}
              {canEdit && atts.length > 0 && (
                <details className="edit" style={{ marginTop: 10 }}>
                  <summary>Remove someone</summary>
                  <div className="stack" style={{ gap: 4 }}>
                    {atts.map((a) => (
                      <form key={a.id} action={removeAttendee} className="spread"><Hidden values={{ project_id: p.id, id: m.id, attendee: a.id }} /><span>{a.name}</span><button className="link muted small">remove</button></form>
                    ))}
                  </div>
                </details>
              )}
              {canEdit && (
                <div className="stack" style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                  {invitable.length > 0 && (
                    <form action={addAttendee} className="row"><Hidden values={{ project_id: p.id, id: m.id }} />
                      <select name="user_id" required defaultValue=""><option value="" disabled>Add team member…</option>{invitable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button className="ghost sm">Add</button></form>
                  )}
                  <form action={addAttendee} className="row"><Hidden values={{ project_id: p.id, id: m.id }} />
                    <input name="name" placeholder="Outside guest" required style={{ width: 140 }} /><input name="company" placeholder="Company" style={{ width: 110 }} /><button className="ghost sm">Add</button></form>
                </div>
              )}
            </div>
            {canEdit && (
              <form action={deleteMeeting}><Hidden values={{ project_id: p.id, id: m.id }} />
                <ConfirmButton className="link muted small" message="Delete this meeting with its agenda, minutes and actions?">Delete this meeting</ConfirmButton></form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
