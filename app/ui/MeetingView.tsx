import Link from "next/link";
import { notFound } from "next/navigation";
import { meetingBase, peopleFor } from "@/lib/meetings";
import { q, q1 } from "@/lib/db";
import { dmy, today } from "@/lib/fmt";
import { ITEM_STATUSES, MEETING_SERIES, MEETING_STATUSES } from "@/lib/controls";
import { addAttendee, deleteMeeting, nextMeeting, removeAttendee, saveAttendance, saveMeeting } from "@/app/actions/meetings";
import { addMinuteItem, addMinuteItemsFromText, deleteMinuteItem, loadOpenMinuteItems, saveMinuteItem } from "@/app/actions/minutes";
import { ConfirmButton } from "@/app/ui/Confirm";
import { ItemStatus } from "@/app/ui/ItemStatus";
import { PrintButton } from "@/app/ui/PrintButton";
import { getT } from "@/lib/i18n/server";
import { Avatar, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";

type Meeting = { id: number; number: number; series_no: number | null; title: string; series: string | null; meeting_date: string; start_time: string | null; end_time: string | null; location: string | null; status: string; notes: string | null; creator: string | null };
type Att = { id: number; user_id: number | null; name: string; company: string | null; present: boolean };
type Item = {
  id: number; ref_no: number | null; topic: string; area: string | null; notes: string | null; status: string; assignee_id: number | null; assignee: string | null;
  due_date: string | null; closed_on: string | null; from_no: number | null; prev_notes: string | null; raised_on: string | null; times: number;
};

/** One meeting of a project (pid) or of the company (pid = null): its minute items, notes and attendees. */
export async function MeetingView({ pid, canEdit, meetingId, sp }: { pid: number | null; canEdit: boolean; meetingId: string; sp: SP }) {
  const { t } = await getT();
  const mid = Number(meetingId);
  const m = Number.isInteger(mid) ? await q1<Meeting>("SELECT m.*, u.name AS creator FROM meetings m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = $1 AND m.project_id IS NOT DISTINCT FROM $2::int", [mid, pid]) : null;
  if (!m) notFound();
  const [atts, items, people, areas] = await Promise.all([
    q<Att>("SELECT id, user_id, name, company, present FROM meeting_attendees WHERE meeting_id = $1 ORDER BY name", [m.id]),
    q<Item>(
      `SELECT i.id, i.ref_no, i.topic, i.area, i.notes, i.status, i.assignee_id, u.name AS assignee, i.due_date, i.closed_on,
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
         UNION SELECT name FROM projects WHERE $1::int IS NULL AND NOT archived) a ORDER BY lower(area)`, [pid, m.series])]);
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

  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ {t("Meetings")}</Link>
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
              <div className="muted small" style={{ marginBottom: 10 }}>{t("Items that are not closed come back in the next meeting of this type, with the same number, until somebody closes them.")}</div>
              {items.length === 0 && <div className="muted">{t("No items yet.")}</div>}
              {[...groups].map(([area, list]) => (
                <div key={area || "-"} className="mgroup">
                  {(groups.size > 1 || area) && <div className="mgroup-head">{area || t("General")}</div>}
                  {list.map((i) => {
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
                                <input name="area" list="areas" defaultValue={i.area ?? ""} placeholder={t("Site / lot")} style={{ width: 170 }} />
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
                  })}
                </div>
              ))}
              {canEdit && (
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

            <div className="card">
              <h2>{t("General notes")}</h2>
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
                    <label className="f wide"><span>{t("Minutes / summary")}</span><textarea name="notes" rows={4} defaultValue={m.notes ?? ""} /></label>
                  </div>
                  <div><button>{t("Save meeting")}</button></div>
                </form>
              ) : <div style={{ whiteSpace: "pre-wrap" }}>{m.notes || <span className="muted">{t("No notes.")}</span>}</div>}
            </div>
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
