"use server";
import { redirect } from "next/navigation";
import { q, q1, tx, type Tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity, nextNumber } from "@/lib/records";
import { MEETING_STATUSES } from "@/lib/controls";
import { iso } from "@/lib/fmt";

const here = (pid: number, mid: number) => `/projects/${pid}/meetings/${mid}`;

/** Loads every unfinished agenda item and action of the earlier meetings in the same series into a new meeting, and marks the originals as carried so they are not loaded twice. */
async function carryUnfinished(c: Tx, pid: number, newId: number, series: string | null, date: string, number: number) {
  await c.query(
    `WITH src AS (
       UPDATE meeting_items i SET carried = true FROM meetings m
       WHERE m.id = i.meeting_id AND m.project_id = $2 AND m.series IS NOT DISTINCT FROM $3::text AND (m.meeting_date, m.number) < ($4::date, $5::int) AND NOT i.done AND NOT i.carried
       RETURNING i.id, i.meeting_id, i.kind, i.topic, i.notes, i.assignee_id, i.due_date)
     INSERT INTO meeting_items (meeting_id, kind, topic, notes, assignee_id, due_date, carried_from)
     SELECT $1, kind, topic, notes, assignee_id, due_date, meeting_id FROM src ORDER BY meeting_id, id`, [newId, pid, series, date, number]);
}

export async function createMeeting(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const title = s(fd, "title"), date = s(fd, "meeting_date");
  if (!title || !date) fail(`/projects/${pid}/meetings?new=1`, "A meeting needs a title and a date");
  const mid = await tx(async (c) => {
    const num = await nextNumber(c, "meetings", pid);
    const m = (await c.query<{ id: number }>(
      `INSERT INTO meetings (project_id, number, title, series, meeting_date, start_time, end_time, location, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [pid, num, title, s(fd, "series"), date, s(fd, "start_time"), s(fd, "end_time"), s(fd, "location"), u.uid])).rows[0].id;
    await carryUnfinished(c, pid, m, s(fd, "series"), date, num);
    // invite the whole project team by default; names can be removed on the meeting page
    if (fd.get("invite_team")) {
      await c.query(
        `INSERT INTO meeting_attendees (meeting_id, user_id, name)
         SELECT $1, x.id, x.name FROM users x WHERE x.active AND EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = $2 AND m.user_id = x.id AND m.role <> 'follower')`, [m, pid]);
    }
    return m;
  });
  await logActivity(pid, "meeting", mid, u.uid, "scheduled meeting", title);
  redirect(here(pid, mid));
}

export async function saveMeeting(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  const title = s(fd, "title"), date = s(fd, "meeting_date");
  if (!title || !date) fail(here(pid, mid), "A meeting needs a title and a date");
  const status = MEETING_STATUSES.some((x) => x.key === s(fd, "status")) ? s(fd, "status") : "scheduled";
  await q(
    `UPDATE meetings SET title=$3, series=$4, meeting_date=$5, start_time=$6, end_time=$7, location=$8, status=$9, notes=$10, updated_at=now() WHERE id=$1 AND project_id=$2`,
    [mid, pid, title, s(fd, "series"), date, s(fd, "start_time"), s(fd, "end_time"), s(fd, "location"), status, s(fd, "notes")]);
  redirect(`${here(pid, mid)}?saved=1`);
}

export async function deleteMeeting(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM meetings WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/meetings?saved=1`);
}

async function owns(pid: number, mid: number) {
  if (!(await q1("SELECT 1 FROM meetings WHERE id = $1 AND project_id = $2", [mid, pid]))) throw new Error("Meeting not found");
}

export async function addAttendee(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const uid = id(fd, "user_id");
  if (uid) {
    const u = await q1<{ name: string }>("SELECT name FROM users WHERE id = $1", [uid]);
    if (u && !(await q1("SELECT 1 FROM meeting_attendees WHERE meeting_id = $1 AND user_id = $2", [mid, uid])))
      await q("INSERT INTO meeting_attendees (meeting_id, user_id, name) VALUES ($1,$2,$3)", [mid, uid, u.name]);
  } else if (s(fd, "name")) {
    await q("INSERT INTO meeting_attendees (meeting_id, name, company) VALUES ($1,$2,$3)", [mid, s(fd, "name"), s(fd, "company")]);
  }
  redirect(`${here(pid, mid)}#attendees`);
}

export async function saveAttendance(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const present = fd.getAll("present").map(Number).filter((x) => Number.isInteger(x));
  await q("UPDATE meeting_attendees SET present = (id = ANY($2)) WHERE meeting_id = $1", [mid, present]);
  redirect(`${here(pid, mid)}?saved=1#attendees`);
}

export async function removeAttendee(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  await q("DELETE FROM meeting_attendees WHERE id = $1 AND meeting_id = $2", [id(fd, "attendee"), mid]);
  redirect(`${here(pid, mid)}#attendees`);
}

export async function addItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const kind = s(fd, "kind") === "action" ? "action" : "agenda";
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), kind === "action" ? "Describe the action" : "Give the agenda item a topic");
  await q("INSERT INTO meeting_items (meeting_id, kind, topic, assignee_id, due_date) VALUES ($1,$2,$3,$4,$5)", [mid, kind, topic, id(fd, "assignee_id"), s(fd, "due_date")]);
  redirect(`${here(pid, mid)}#${kind}`);
}

export async function saveItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), "An item needs a topic");
  await q("UPDATE meeting_items SET topic=$3, notes=$4, assignee_id=$5, due_date=$6 WHERE id=$1 AND meeting_id=$2", [id(fd, "item"), mid, topic, s(fd, "notes"), id(fd, "assignee_id"), s(fd, "due_date")]);
  redirect(`${here(pid, mid)}?saved=1#${s(fd, "kind") === "action" ? "action" : "agenda"}`);
}

export async function toggleItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  await q("UPDATE meeting_items SET done = NOT done WHERE id = $1 AND meeting_id = $2", [id(fd, "item"), mid]);
  redirect(`${here(pid, mid)}#${s(fd, "kind") === "agenda" ? "agenda" : "action"}`);
}

export async function deleteItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  await q("DELETE FROM meeting_items WHERE id = $1 AND meeting_id = $2", [id(fd, "item"), mid]);
  redirect(`${here(pid, mid)}#${s(fd, "kind") === "action" ? "action" : "agenda"}`);
}

/** "Next meeting": a week later, same series, place and invitees; unfinished items are carried over. */
export async function nextMeeting(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const m = await q1<{ title: string; series: string | null; meeting_date: string; start_time: string | null; end_time: string | null; location: string | null }>(
    "SELECT title, series, meeting_date, start_time, end_time, location FROM meetings WHERE id = $1 AND project_id = $2", [mid, pid]);
  if (!m) fail(`/projects/${pid}/meetings`, "Meeting not found");
  const d = new Date(m.meeting_date + "T00:00:00");
  d.setDate(d.getDate() + 7);
  const nid = await tx(async (c) => {
    const num = await nextNumber(c, "meetings", pid);
    const x = (await c.query<{ id: number }>(
      `INSERT INTO meetings (project_id, number, title, series, meeting_date, start_time, end_time, location, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [pid, num, m.title.replace(/(\d+)\s*$/, (x) => String(Number(x) + 1)), m.series, iso(d), m.start_time, m.end_time, m.location, u.uid])).rows[0].id;
    await c.query("INSERT INTO meeting_attendees (meeting_id, user_id, name, company) SELECT $1, user_id, name, company FROM meeting_attendees WHERE meeting_id = $2", [x, mid]);
    await carryUnfinished(c, pid, x, m.series, iso(d), num);
    return x;
  });
  await logActivity(pid, "meeting", nid, u.uid, "scheduled meeting", m.title);
  redirect(here(pid, nid));
}
