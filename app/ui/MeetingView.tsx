import Link from "next/link";
import { notFound } from "next/navigation";
import { meetingBase, peopleFor } from "@/lib/meetings";
import { q, q1 } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { ITEM_STATUSES, MEETING_SERIES, MEETING_STATUSES } from "@/lib/controls";
import { addAttendee, deleteMeeting, moveToCompany, nextMeeting, removeAttendee, saveAttendance, saveMeeting } from "@/app/actions/meetings";
import { addMeetingProject, addMinuteItem, addMinuteItemsFromText, deleteMinuteItem, loadOpenMinuteItems, removeMeetingProject, saveMinuteItem, saveProjectMinutes } from "@/app/actions/minutes";
import { ConfirmButton } from "@/app/ui/Confirm";
import { ItemStatus } from "@/app/ui/ItemStatus";
import { PrintButton } from "@/app/ui/PrintButton";
import { getT } from "@/lib/i18n/server";
import { Avatar, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";

type Meeting = { id: number; number: number; series_no: number | null; title: string; series: string | null; meeting_date: string; start_time: string | null; end_time: string | null; location: string | null; status: string; notes: string | null; creator: string | null };
type Att = { id: number; user_id: number | null; name: string; company: string | null; present: boolean };
type Agenda = { project_id: number; name: string; notes: string | null; prev_notes: string | null };
type Item = {
  project_id: number | null; id: number; ref_no: number | null; topic: string; area: string | null; notes: string | null; status: string; assignee_id: number | null; assignee: string | null;
  due_date: string | null; closed_on: string | null; from_no: number | null; prev_notes: string | null; raised_on: string | null; times: number;
};

/** One meeting of a project (pid) or of the company (pid = null): its minute items, notes and attendees. */
export async function MeetingView({ pid, canEdit, meetingId, sp }: { pid: number | null; canEdit: boolean; meetingId: string; sp: SP }) {
  const { t } = await getT();
  const mid = Number(meetingId);
  const m = Number.isInteger(mid) ? await q1<Meeting>("SELECT m.*, u.name AS creator FROM meetings m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = $1 AND m.project_id IS NOT DISTINCT FROM $2::int", [mid, pid]) : null;
  if (!m) notFound();
  const [atts, items, people, areas, agenda, projects] = await Promise.all([
    q<Att>("SELECT id, user_id, name, company, present FROM meeting_attendees WHERE meeting_id = $1 ORDER BY name", [m.id]),
    q<Item>(
      `SELECT i.project_id, i.id, i.ref_no, i.topic, i.area, i.notes, i.status, i.assignee_id, u.name AS assignee, i.due_date, i.closed_on,
         (SELECT x.series_no FROM meetings x WHERE x.id = i.carried_from) AS from_no,
         (SELECT pi.notes FROM meeting_items pi WHERE pi.meeting_id = i.carried_from AND pi.item_key = i.item_key) AS prev_notes,
         (SELECT min(x.meeting_date) FROM meeting_items r JOIN meetings x ON x.id = r.meeting_id WHERE r.item_key = i.item_key) AS raised_on,
         (SELECT count(*)::int FROM meeting_items r JOIN meetings x ON x.id = r.meeting_id WHERE r.item_key = i.item_key AND (x.meeting_date, x.number) <= ($2::date, $3::int)) AS times
       FROM meeting_items i LEFT JOIN users u ON u.id = i.assignee_id WHERE i.meeting_id = $1
       ORDER BY lower(COALESCE(i.area, '')), i.ref_no, i.id`, [m.id, m.meeting_date, m.number]),
    peopleFor(pid),
    // the sites / lots already used by this type of meeting, and (for the company) the project names
    q<{ area: string }>(
      `SELECT area FROM (
         SELECT i.area FROM meeting_items i JOIN meetings x ON x.id = i.meeting_id
          WHERE x.project_id IS NOT DISTINCT FROM $1::int AND x.series IS NOT DISTINCT FROM $2::text AND i.area IS NOT NULL
         UNION SELECT name FROM projects WHERE $1::int IS NULL AND NOT archived) a ORDER BY lower(area)`, [pid, m.series]),
    // company meetings: the projects on the agenda, with their minutes and the minutes of the meeting before
    pid ? Promise.resolve([] as Agenda[]) : q<Agenda>(
      `SELECT n.project_id, p.name, n.notes,
         (SELECT o.notes FROM meeting_project_notes o JOIN meetings om ON om.id = o.meeting_id
           WHERE o.project_id = n.project_id AND om.project_id IS NULL AND om.series IS NOT DISTINCT FROM $2::text AND om.id <> $1 AND (om.meeting_date, om.number) < ($3::date, $4::int) AND o.notes IS NOT NULL
           ORDER BY om.meeting_date DESC, om.number DESC LIMIT 1) AS prev_notes
         FROM meeting_project_notes n JOIN projects p ON p.id = n.project_id WHERE n.meeting_id = $1 ORDER BY lower(p.name)`, [m.id, m.series, m.meeting_date, m.number]),
    pid ? Promise.resolve([] as { id: number; name: string }[]) : q<{ id: number; name: string }>("SELECT id, name FROM projects WHERE NOT archived ORDER BY lower(name)")]);
  const base = meetingBase(pid);
  const t0 = today();
  const invitable = people.filter((x) => !atts.some((a) => a.user_id === x.id));
  const seriesList = [...new Set([...MEETING_SERIES, ...(m.series ? [m.series] : [])])];
  const open = items.filter((i) => i.status !== "closed").length;
  // the items grouped by site / lot, items without one first
  const groups = new Map<string, Item[]>();
  for (const i of items) groups.set(i.area ?? "", [...(groups.get(i.area ?? "") ?? []), i]);

  const assignee = (cur?: number | null) => (
    <select name="assignee_id" defaultValue={cur ?? ""}><option value="">{t("Unassigned")}</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  );

  const projectSelect = (cur?: number | null, required = false) => (
    <select name="item_project" defaultValue={cur ?? ""} required={required}><option value="" disabled={required}>{t("Project")}</option>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  );
  const renderItem = (i: Item) => {
    const closed = i.status === "closed";
    return (
      <div key={i.id} className={`item${closed ? " done" : ""}`}>
        <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <span className="muted small" style={{ minWidth: 34, paddingTop: 2 }}>#{i.ref_no}</span>
          <div className="grow">
            <div className="topic">{i.topic}</div>
            <div className="muted small">
              {i.assignee ? <span className="ball"><Avatar name={i.assignee} />{i.assignee}</span> : t("Unassigned")}
              {i.due_date && <> · {t("due")} <span className={!closed && i.due_date < t0 ? "overdue" : ""}>{dmy(i.due_date)}</span></>}
              {i.times > 1 && i.raised_on && <> · {t("raised {date}, in {n} meetings", { date: dmy(i.raised_on), n: i.times })}</>}
              {closed && i.closed_on && <> · {t("closed {date}", { date: dmy(i.closed_on) })}</>}
            </div>
            {i.prev_notes && <div className="muted small" style={{ marginTop: 3 }}>{t("Last meeting:")} {i.prev_notes}</div>}
            {i.notes && <div style={{ whiteSpace: "pre-wrap", marginTop: 3 }}>{i.notes}</div>}
          </div>
          {canEdit ? <ItemStatus projectId={pid} meetingId={m.id} itemId={i.id} value={i.status} /> : <OptBadge list={ITEM_STATUSES} k={i.status} />}
        </div>
        {canEdit && (
          <details className="edit" style={{ marginLeft: 44 }}>
            <summary>{t("Edit / update")}</summary>
            <form action={saveMinuteItem} className="stack">
              <Hidden values={{ project_id: pid, id: m.id, item: i.id }} />
              <input name="topic" defaultValue={i.topic} required />
              <div className="row">
                {pid ? <input name="area" list="areas" defaultValue={i.area ?? ""} placeholder={t("Site / lot")} style={{ width: 170 }} /> : projectSelect(i.project_id)}
                {assignee(i.assignee_id)}<input type="date" name="due_date" defaultValue={i.due_date ?? ""} />
                <select name="status" defaultValue={i.status}>{ITEM_STATUSES.map((o) => <option key={o.key} value={o.key}>{t(o.label)}</option>)}</select>
              </div>
              <textarea name="notes" rows={2} defaultValue={i.notes ?? ""} placeholder={t("Update from this meeting")} />
              <div className="row"><button className="sm">{t("Save")}</button></div>
            </form>
            <form action={deleteMinuteItem} style={{ marginTop: 6 }}><Hidden values={{ project_id: pid, id: m.id, item: i.id }} /><button className="link muted small">{t("remove item")}</button></form>
          </details>
        )}
      </div>
    );
  };
  // company meeting: one section per project on the agenda, items without a project last
  const loose = items.filter((i) => !i.project_id || !agenda.some((a) => a.project_id === i.project_id));
  const sections = pid ? [] : [
    ...agenda.map((a) => ({ ...a, items: items.filter((i) => i.project_id === a.project_id) })),
    ...(loose.length ? [{ project_id: 0, name: "", notes: null as string | null, prev_notes: null as string | null, items: loose }] : []),
  ];

  const Box = pid ? "div" : "details";
  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ {pid ? t("Meetings") : t("Production meetings")}</Link>
        <h1><span className="muted">#{m.series_no ?? m.number}</span> {m.title}</h1>
        <OptBadge list={MEETING_STATUSES} k={m.status} />
        <span className="muted">{dmy(m.meeting_date)}{m.start_time && ` · ${m.start_time}${m.end_time ? `–${m.end_time}` : ""}`}{m.location && ` · ${m.location}`}</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <PrintButton label="Print minutes" />
          {canEdit && (
            <form action={nextMeeting}><Hidden values={{ project_id: pid, id: m.id }} /><button className="ghost" title={t("A week later, same people, every item that is not closed comes with it")}>{t("Create next meeting")}</button></form>
          )}
        </div>
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            <div className="card" id="items">
              <div className="spread" style={{ marginBottom: 6 }}>
                <h2 style={{ margin: 0 }}>{t("Minute items")} <span className="muted small">{t("{open} open · {closed} closed", { open, closed: items.length - open })}</span></h2>
                {canEdit && (
                  <form action={loadOpenMinuteItems}><Hidden values={{ project_id: pid, id: m.id }} />
                    <button className="ghost sm" title={t("Adds the items of earlier meetings of this type that are not closed and are not here yet")}>{t("Load open items from earlier meetings")}</button></form>
                )}
              </div>
              <div className="muted small" style={{ marginBottom: 10 }}>{pid ? t("Items that are not closed come back in the next meeting of this type, with the same number, until somebody closes them.") : t("The projects stay on the meeting every week. Actions that are not closed come back in the next meeting, with the same number, until somebody closes them.")}</div>
              {pid ? (
                <>
                  {items.length === 0 && <div className="muted">{t("No items yet.")}</div>}
                  {[...groups].map(([area, list]) => (
                    <div key={area || "-"} className="mgroup">
                      {(groups.size > 1 || area) && <div className="mgroup-head">{area || t("General")}</div>}
                      {list.map(renderItem)}
                    </div>
                  ))}
                </>
              ) : (
                <>
                  {sections.length === 0 && <div className="callout" style={{ background: "#f3f7fc", border: "1px solid #cfe0f3", borderRadius: 6, padding: "10px 12px", marginBottom: 10 }}>{t("Start by adding the projects you will discuss: choose one below and press “Add project to the meeting”. Each project then gets its own minutes box and its own actions, and every action has a status menu (Open, In progress, On hold, Closed).")}</div>}
                  {sections.map((s) => (
                    <div key={s.project_id} id={`p${s.project_id}`} className="mgroup">
                      <div className="mgroup-head spread">
                        {s.project_id ? <Link href={`/projects/${s.project_id}`}>{s.name}</Link> : t("General")}
                        {canEdit && s.project_id > 0 && (
                          <form action={removeMeetingProject}><Hidden values={{ id: m.id, item_project: s.project_id }} />
                            <ConfirmButton className="link muted small" message={t("Take this project off the meeting? Its items and minutes here are deleted.")}>{t("remove project")}</ConfirmButton></form>
                        )}
                      </div>
                      {s.project_id > 0 && (
                        <div style={{ margin: "6px 0 10px" }}>
                          {s.prev_notes && <div className="muted small" style={{ marginBottom: 4, whiteSpace: "pre-wrap" }}>{t("Last meeting:")} {s.prev_notes}</div>}
                          {canEdit ? (
                            <form action={saveProjectMinutes} className="stack" style={{ gap: 6 }}><Hidden values={{ id: m.id, item_project: s.project_id }} />
                              <textarea name="notes" rows={3} defaultValue={s.notes ?? ""} placeholder={t("Minutes for this project")} />
                              <div><button className="ghost sm">{t("Save minutes")}</button></div>
                            </form>
                          ) : s.notes ? <div style={{ whiteSpace: "pre-wrap" }}>{s.notes}</div> : null}
                        </div>
                      )}
                      {s.items.map(renderItem)}
                      {canEdit && s.project_id > 0 && (
                        <form action={addMinuteItem} className="row" style={{ marginTop: 8 }}>
                          <Hidden values={{ id: m.id, item_project: s.project_id }} />
                          <input name="topic" placeholder={t("Add an action")} required style={{ flex: 1, minWidth: 180 }} />
                          {assignee()}<input type="date" name="due_date" /><button className="ghost">{t("Add")}</button>
                        </form>
                      )}
                    </div>
                  ))}
                  {canEdit && (
                    <form action={addMeetingProject} className="row" style={{ marginTop: 14, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                      <Hidden values={{ id: m.id }} />
                      {projectSelect()}
                      <input name="new_project" placeholder={t("or a new project name")} style={{ width: 190 }} />
                      <button className="ghost">{t("Add project to the meeting")}</button>
                    </form>
                  )}
                  {canEdit && (
                    <form action={addMinuteItem} className="row" style={{ marginTop: 10 }}>
                      <Hidden values={{ id: m.id }} />
                      <input name="topic" placeholder={t("Add a general action (not for one project)")} style={{ flex: 1, minWidth: 220 }} />
                      {assignee()}<input type="date" name="due_date" /><button className="ghost">{t("Add")}</button>
                    </form>
                  )}
                </>
              )}
              {canEdit && pid && (
                <>
                  <datalist id="areas">{areas.map((a) => <option key={a.area} value={a.area} />)}</datalist>
                  <form action={addMinuteItem} className="row" style={{ marginTop: 12 }}>
                    <Hidden values={{ project_id: pid, id: m.id }} />
                    <input name="topic" placeholder={t("Add item")} required style={{ flex: 1, minWidth: 200 }} />
                    <input name="area" list="areas" placeholder={t("Site / lot")} style={{ width: 150 }} />
                    {assignee()}<input type="date" name="due_date" /><button className="ghost">{t("Add")}</button>
                  </form>
                  <details className="edit" style={{ marginTop: 10 }}>
                    <summary>{t("Paste several items")}</summary>
                    <form action={addMinuteItemsFromText} className="stack">
                      <Hidden values={{ project_id: pid, id: m.id }} />
                      <textarea name="text" rows={7} required placeholder={"SITE: Lote 1054 VDL\n1- Complete backfilling\n2- Complete waterproofing of basement walls\n\nSITE: Margarida\n1- Decision on porous concrete"} />
                      <div className="muted small">{t("One item per line. A line like “SITE: Lote 1054 VDL” sets the site for the lines below it; a leading “1-” is removed.")}</div>
                      <div className="row"><button className="sm">{t("Add the lines as items")}</button></div>
                    </form>
                  </details>
                </>
              )}
            </div>

            {/* production meetings: the details (title, date, status) are tucked away, the minutes go in the project sections above */}
            <Box className={pid ? "card" : "card edit"}>
              {pid ? <h2>{t("Meeting details")}</h2> : <summary>{t("Meeting details")}</summary>}
              {canEdit ? (
                <form action={saveMeeting} className="stack">
                  <Hidden values={{ project_id: pid, id: m.id }} />
                  <div className="fields">
                    <label className="f wide"><span>{t("Title")}</span><input name="title" required defaultValue={m.title} /></label>
                    <label className="f"><span>{t("Type")}</span><select name="series" defaultValue={m.series ?? ""}><option value="">—</option>{seriesList.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select></label>
                    <label className="f"><span>{t("Status")}</span><select name="status" defaultValue={m.status}>{MEETING_STATUSES.map((s) => <option key={s.key} value={s.key}>{t(s.label)}</option>)}</select></label>
                    <label className="f"><span>{t("Date")}</span><input type="date" name="meeting_date" required defaultValue={m.meeting_date} /></label>
                    <label className="f"><span>{t("Start")}</span><input type="time" name="start_time" defaultValue={m.start_time ?? ""} /></label>
                    <label className="f"><span>{t("End")}</span><input type="time" name="end_time" defaultValue={m.end_time ?? ""} /></label>
                    <label className="f"><span>{t("Location")}</span><input name="location" defaultValue={m.location ?? ""} /></label>
                    {pid ? <label className="f wide"><span>{t("Notes for the whole meeting (optional)")}</span><textarea name="notes" rows={4} defaultValue={m.notes ?? ""} /></label> : <input type="hidden" name="notes" value={m.notes ?? ""} />}
                  </div>
                  <div><button>{t("Save meeting")}</button></div>
                </form>
              ) : <div style={{ whiteSpace: "pre-wrap" }}>{m.notes || <span className="muted">{t("No notes.")}</span>}</div>}
            </Box>
          </div>

          <div className="stack">
            <div className="card" id="attendees">
              <h2>{t("Attendees")} <span className="muted small">{t("{n}/{total} present", { n: atts.filter((a) => a.present).length, total: atts.length })}</span></h2>
              {atts.length === 0 && <div className="muted">{t("Nobody invited yet.")}</div>}
              {atts.length > 0 && (
                <form action={saveAttendance}>
                  <Hidden values={{ project_id: pid, id: m.id }} />
                  <div className="stack" style={{ gap: 6 }}>
                    {atts.map((a) => (
                      <label key={a.id} className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                        <input type="checkbox" name="present" value={a.id} defaultChecked={a.present} disabled={!canEdit} />
                        <span className="grow">{a.name}{a.company && <span className="muted small"> · {a.company}</span>}</span>
                      </label>
                    ))}
                  </div>
                  {canEdit && <div style={{ marginTop: 10 }}><button className="ghost sm">{t("Save attendance")}</button></div>}
                </form>
              )}
              {canEdit && atts.length > 0 && (
                <details className="edit" style={{ marginTop: 10 }}>
                  <summary>{t("Remove someone")}</summary>
                  <div className="stack" style={{ gap: 4 }}>
                    {atts.map((a) => (
                      <form key={a.id} action={removeAttendee} className="spread"><Hidden values={{ project_id: pid, id: m.id, attendee: a.id }} /><span>{a.name}</span><button className="link muted small">{t("remove")}</button></form>
                    ))}
                  </div>
                </details>
              )}
              {canEdit && (
                <div className="stack" style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                  {invitable.length > 0 && (
                    <form action={addAttendee} className="row"><Hidden values={{ project_id: pid, id: m.id }} />
                      <select name="user_id" required defaultValue=""><option value="" disabled>{t("Add team member…")}</option>{invitable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button className="ghost sm">{t("Add")}</button></form>
                  )}
                  <form action={addAttendee} className="row"><Hidden values={{ project_id: pid, id: m.id }} />
                    <input name="name" placeholder={t("Outside guest")} required style={{ width: 140 }} /><input name="company" placeholder={t("Company")} style={{ width: 110 }} /><button className="ghost sm">{t("Add")}</button></form>
                </div>
              )}
            </div>
            {canEdit && pid && (
              <details className="card edit">
                <summary>{t("Move to production meetings")}</summary>
                <form action={moveToCompany} className="stack" style={{ marginTop: 8 }}><Hidden values={{ project_id: pid, id: m.id }} />
                  <div className="muted small">{t("Moves every meeting of this type out of the project and into the production meetings, with their items.")}</div>
                  <label className="row" style={{ gap: 6, alignItems: "flex-start" }}><input type="checkbox" name="items_are_projects" /> <span>{t("The items are projects: each item becomes a project on the meeting (a project that does not exist yet is created) and its notes become that project's minutes")}</span></label>
                  <div><ConfirmButton message={t("Move these meetings to the production meetings?")}>{t("Move")}</ConfirmButton></div>
                </form>
              </details>
            )}
            {canEdit && (
              <form action={deleteMeeting}><Hidden values={{ project_id: pid, id: m.id }} />
                <ConfirmButton className="link muted small" message={t("Delete this meeting with its minutes?")}>{t("Delete this meeting")}</ConfirmButton></form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
