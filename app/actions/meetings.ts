"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q, q1, tx } from "@/lib/db";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity } from "@/lib/records";
import { MEETING_STATUSES } from "@/lib/controls";
import { iso } from "@/lib/fmt";
import { getLang, getT } from "@/lib/i18n/server";
import { loadOpenItems, PROJECT_OF } from "@/lib/minutes";
import { setupProject } from "@/lib/seed";
import { meetingBase, meetingScope, meetingUrl, ownsMeeting } from "@/lib/meetings";

// The number of a meeting inside its series (Production meeting no. 3): the next free one for that series.
const SERIES_NO = (series: string) => `(SELECT COALESCE(MAX(x.series_no), 0) + 1 FROM meetings x WHERE x.project_id IS NOT DISTINCT FROM $1::int AND x.series IS NOT DISTINCT FROM ${series}::text)`;

const here = (pid: number | null, mid: number) => meetingUrl(pid, mid);
// the number of a meeting: next free one in the project, or among the company's own meetings
const nextNo = async (c: import("@/lib/db").Tx, pid: number | null) =>
  (await c.query<{ n: number }>("SELECT COALESCE(MAX(number),0)+1 AS n FROM meetings WHERE project_id IS NOT DISTINCT FROM $1::int", [pid])).rows[0].n;

export async function createMeeting(fd: FormData) {
  const { t } = await getT();
  const { pid, u } = await meetingScope(fd);
  const title = s(fd, "title"), date = s(fd, "meeting_date");
  if (!title || !date) fail(`${meetingBase(pid)}?new=1`, t("A meeting needs a title and a date"));
  const mid = await tx(async (c) => {
    const num = await nextNo(c, pid);
    const m = (await c.query<{ id: number }>(
      `INSERT INTO meetings (project_id, number, title, series, meeting_date, start_time, end_time, location, created_by, series_no) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, ${SERIES_NO("$4")}) RETURNING id`,
      [pid, num, title, s(fd, "series"), date, s(fd, "start_time"), s(fd, "end_time"), s(fd, "location"), u.uid])).rows[0].id;
    await loadOpenItems(c, m); // every item of earlier meetings of this type that is not closed yet
    // a company meeting started from a project's page has that project on its agenda
    const ap = id(fd, "agenda_project");
    if (!pid && ap) await c.query("INSERT INTO meeting_project_notes (meeting_id, project_id) SELECT $1, id FROM projects WHERE id = $2 ON CONFLICT DO NOTHING", [m, ap]);
    // invite the whole project team by default; names can be removed on the meeting page
    if (fd.get("invite_team")) {
      await c.query(
        `INSERT INTO meeting_attendees (meeting_id, user_id, name)
         SELECT $1, x.id, x.name FROM users x WHERE x.active AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = $2 AND m.user_id = x.id AND m.role <> 'follower'))`, [m, pid]);
    }
    return m;
  });
  if (pid) await logActivity(pid, "meeting", mid, u.uid, "scheduled meeting", title);
  redirect(here(pid, mid));
}

export async function saveMeeting(fd: FormData) {
  const { t } = await getT();
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  const title = s(fd, "title"), date = s(fd, "meeting_date");
  if (!title || !date) fail(here(pid, mid), t("A meeting needs a title and a date"));
  const status = MEETING_STATUSES.some((x) => x.key === s(fd, "status")) ? s(fd, "status") : "scheduled";
  const before = await q1<{ series: string | null }>("SELECT series FROM meetings WHERE id = $1 AND project_id IS NOT DISTINCT FROM $2::int", [mid, pid]);
  if (before && (before.series ?? null) !== s(fd, "series"))
    await q(`UPDATE meetings SET series_no = ${SERIES_NO("$2")} WHERE id = $3`, [pid, s(fd, "series"), mid]);
  await q(
    `UPDATE meetings SET title=$3, series=$4, meeting_date=$5, start_time=$6, end_time=$7, location=$8, status=$9, notes=$10, updated_at=now() WHERE id=$1 AND project_id IS NOT DISTINCT FROM $2::int`,
    [mid, pid, title, s(fd, "series"), date, s(fd, "start_time"), s(fd, "end_time"), s(fd, "location"), status, s(fd, "notes")]);
  redirect(`${here(pid, mid)}?saved=1`);
}

export async function deleteMeeting(fd: FormData) {
  const { pid } = await meetingScope(fd);
  await q("DELETE FROM meetings WHERE id = $1 AND project_id IS NOT DISTINCT FROM $2::int", [id(fd, "id"), pid]);
  redirect(`${meetingBase(pid)}?saved=1`);
}

export async function addAttendee(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const uid = id(fd, "user_id");
  if (uid) {
    const u = await q1<{ name: string }>("SELECT name FROM users WHERE id = $1", [uid]);
    if (u && !(await q1("SELECT 1 FROM meeting_attendees WHERE meeting_id = $1 AND user_id = $2", [mid, uid])))
      await q("INSERT INTO meeting_attendees (meeting_id, user_id, name) VALUES ($1,$2,$3)", [mid, uid, u.name]);
  } else if (s(fd, "name")) {
    await q("INSERT INTO meeting_attendees (meeting_id, name, company) VALUES ($1,$2,$3)", [mid, s(fd, "name"), s(fd, "company")]);
  }
  revalidatePath(here(pid, mid));
}

export async function saveAttendance(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const present = fd.getAll("present").map(Number).filter((x) => Number.isInteger(x));
  await q("UPDATE meeting_attendees SET present = (id = ANY($2)) WHERE meeting_id = $1", [mid, present]);
  redirect(`${here(pid, mid)}?saved=1#attendees`);
}

export async function removeAttendee(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  await q("DELETE FROM meeting_attendees WHERE id = $1 AND meeting_id = $2", [id(fd, "attendee"), mid]);
  revalidatePath(here(pid, mid));
}

/** "Next meeting": a week later, same type, place and invitees; every item that is not closed comes with it. */
export async function nextMeeting(fd: FormData) {
  const { t } = await getT();
  const mid = id(fd, "id")!;
  const { pid, u } = await meetingScope(fd);
  const m = await q1<{ title: string; series: string | null; meeting_date: string; start_time: string | null; end_time: string | null; location: string | null }>(
    "SELECT title, series, meeting_date, start_time, end_time, location FROM meetings WHERE id = $1 AND project_id IS NOT DISTINCT FROM $2::int", [mid, pid]);
  if (!m) fail(meetingBase(pid), t("Meeting not found"));
  const d = new Date(m.meeting_date + "T00:00:00");
  d.setDate(d.getDate() + 7);
  const nid = await tx(async (c) => {
    const num = await nextNo(c, pid);
    const x = (await c.query<{ id: number }>(
      `INSERT INTO meetings (project_id, number, title, series, meeting_date, start_time, end_time, location, created_by, series_no) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, ${SERIES_NO("$4")}) RETURNING id`,
      [pid, num, m.title.replace(/(\d+)\s*$/, (x) => String(Number(x) + 1)), m.series, iso(d), m.start_time, m.end_time, m.location, u.uid])).rows[0].id;
    await c.query("INSERT INTO meeting_attendees (meeting_id, user_id, name, company) SELECT $1, user_id, name, company FROM meeting_attendees WHERE meeting_id = $2", [x, mid]);
    await loadOpenItems(c, x);
    return x;
  });
  if (pid) await logActivity(pid, "meeting", nid, u.uid, "scheduled meeting", m.title);
  redirect(here(pid, nid));
}

/**
 * Moves the meetings of this meeting's type (all of them, so the numbers and open items stay together) out of the project
 * and into the company's own meetings. With "items are projects", every item that is named after a project becomes that project
 * on the meeting's agenda (a project that does not exist yet is created, by the account owner) and the item's notes become its minutes.
 */
export async function moveToCompany(fd: FormData) {
  const { t } = await getT();
  const mid = id(fd, "id")!;
  const { pid, u } = await meetingScope(fd);
  if (!pid) fail(here(null, mid), t("This meeting already is a production meeting"));
  await ownsMeeting(pid, mid);
  const asProjects = !!fd.get("items_are_projects");
  if (asProjects && u.role !== "ADMIN") fail(here(pid, mid), t("Only the account owner can create projects"));
  const series = (await q1<{ series: string | null }>("SELECT series FROM meetings WHERE id = $1", [mid]))!.series;
  const created: number[] = [];
  await tx(async (c) => {
    const ms = (await c.query<{ id: number }>(
      "SELECT id FROM meetings WHERE project_id = $1 AND series IS NOT DISTINCT FROM $2::text ORDER BY meeting_date, number", [pid, series])).rows.map((r) => r.id);
    // item numbers continue after the company's own items of this type
    const off = (await c.query<{ n: number }>(
      "SELECT COALESCE(MAX(i.ref_no), 0) AS n FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id WHERE m.project_id IS NULL AND m.series IS NOT DISTINCT FROM $1::text", [series])).rows[0].n;
    if (off) await c.query("UPDATE meeting_items SET ref_no = ref_no + $2 WHERE meeting_id = ANY($1)", [ms, off]);
    if (asProjects) {
      const known = new Map<string, number>();
      for (const it of (await c.query<{ id: number; meeting_id: number; topic: string; notes: string | null }>(
        "SELECT id, meeting_id, topic, notes FROM meeting_items WHERE meeting_id = ANY($1) ORDER BY id", [ms])).rows) {
        const key = it.topic.trim().toLowerCase();
        let project = known.get(key) ?? (await c.query<{ id: number }>("SELECT id FROM projects WHERE lower(name) = $1 OR lower(code) = $1 ORDER BY archived, id LIMIT 1", [key])).rows[0]?.id;
        if (!project) {
          project = (await c.query<{ id: number }>("INSERT INTO projects (name) VALUES ($1) RETURNING id", [it.topic.trim()])).rows[0].id;
          await c.query("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,'admin') ON CONFLICT DO NOTHING", [project, u.uid]);
          created.push(project);
        }
        known.set(key, project);
        await c.query("INSERT INTO meeting_project_notes (meeting_id, project_id, notes) VALUES ($1,$2,$3) ON CONFLICT (meeting_id, project_id) DO UPDATE SET notes = COALESCE(meeting_project_notes.notes, EXCLUDED.notes)", [it.meeting_id, project, it.notes]);
        await c.query("DELETE FROM meeting_items WHERE id = $1", [it.id]);
      }
    }
    for (const m of ms) {
      const num = await nextNo(c, null);
      await c.query(`UPDATE meetings SET project_id = NULL, number = $2, series_no = ${SERIES_NO("$3")}, updated_at = now() WHERE id = $4`, [null, num, series, m]);
    }
    await c.query(`UPDATE meeting_items SET project_id = ${PROJECT_OF("area")} WHERE meeting_id = ANY($1)`, [ms]);
  });
  // the standard set-up of a new project runs on its own connection, so only after the transaction is done
  const lang = await getLang();
  for (const p of created) await setupProject(p, lang);
  redirect(here(null, mid));
}
