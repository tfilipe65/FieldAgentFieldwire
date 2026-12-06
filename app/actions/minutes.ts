"use server";
// Minute items of a meeting: add, paste several, edit, change status, remove, and load the open items of earlier meetings.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q, q1, tx } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createProjectNamed } from "@/lib/projects";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { ITEM_STATUSES } from "@/lib/controls";
import { createItem, loadOpenItems, parseMinutes, PROJECT_OF } from "@/lib/minutes";
import { meetingScope, meetingUrl, ownsMeeting } from "@/lib/meetings";
import { getT } from "@/lib/i18n/server";

const here = (pid: number | null, mid: number) => meetingUrl(pid, mid);
const refresh = (pid: number | null, mid: number) => revalidatePath(here(pid, mid));
const status = (fd: FormData) => (ITEM_STATUSES.some((x) => x.key === s(fd, "status")) ? s(fd, "status")! : "open");

export async function addMinuteItem(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), (await getT()).t("Describe the item"));
  await tx((c) => createItem(c, mid, { topic, area: s(fd, "area"), project_id: id(fd, "item_project"), assignee_id: id(fd, "assignee_id"), due_date: s(fd, "due_date") }));
  refresh(pid, mid);
}

/** Several items at once from pasted minutes ("SITE: Lote 1054 VDL" then "1- ..." lines). */
export async function addMinuteItemsFromText(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const items = parseMinutes(s(fd, "text") ?? "");
  if (items.length === 0) fail(here(pid, mid), (await getT()).t("Nothing to add: paste one item per line"));
  await tx(async (c) => { for (const it of items) await createItem(c, mid, it); });
  redirect(`${here(pid, mid)}?saved=1#items`);
}

export async function saveMinuteItem(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), (await getT()).t("An item needs a description"));
  const st = status(fd);
  await q(
    `UPDATE meeting_items SET topic=$3, area=COALESCE((SELECT p.name FROM projects p WHERE p.id = $9::int), $4), notes=$5, assignee_id=$6, due_date=$7, status=$8,
       project_id = COALESCE((SELECT project_id FROM meetings WHERE id = $2), $9::int, ${PROJECT_OF("$4::text")}),
       closed_on = CASE WHEN $8::text = 'closed' THEN COALESCE(closed_on, CURRENT_DATE) ELSE NULL END
     WHERE id=$1 AND meeting_id=$2`,
    [id(fd, "item"), mid, topic, s(fd, "area"), s(fd, "notes"), id(fd, "assignee_id"), s(fd, "due_date"), st, id(fd, "item_project")]);
  redirect(`${here(pid, mid)}?saved=1#items`);
}

/** The quick status menu on each item. */
export async function setMinuteItemStatus(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  await q(
    `UPDATE meeting_items SET status = $3, closed_on = CASE WHEN $3::text = 'closed' THEN COALESCE(closed_on, CURRENT_DATE) ELSE NULL END WHERE id = $1 AND meeting_id = $2`,
    [id(fd, "item"), mid, status(fd)]);
  refresh(pid, mid);
}

export async function deleteMinuteItem(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  await q("DELETE FROM meeting_items WHERE id = $1 AND meeting_id = $2", [id(fd, "item"), mid]);
  refresh(pid, mid);
}

/** Pulls in the open items of earlier meetings of the same series that are not in this meeting yet. */
export async function loadOpenMinuteItems(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const n = await tx((c) => loadOpenItems(c, mid));
  const { t } = await getT();
  if (n === 0) fail(here(pid, mid), t("No open items to load from earlier meetings"));
  redirect(`${here(pid, mid)}?saved=1#items`);
}

/** Puts a project on the agenda of a company meeting: an existing one, or (owner only) a new one made from its name. */
export async function addMeetingProject(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const { t } = await getT();
  let project = id(fd, "item_project");
  const name = s(fd, "new_project");
  if (!project && name) {
    const u = await requireUser();
    if (u.role !== "ADMIN") fail(here(pid, mid), t("Only the account owner can create projects"));
    project = (await q1<{ id: number }>("SELECT id FROM projects WHERE lower(name) = lower($1) OR lower(code) = lower($1) ORDER BY id LIMIT 1", [name]))?.id ?? (await createProjectNamed(name, u.uid));
  }
  if (!project) fail(here(pid, mid), t("Choose a project"));
  await q("INSERT INTO meeting_project_notes (meeting_id, project_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [mid, project]);
  refresh(pid, mid);
}

/** The minutes of one project in this meeting. */
export async function saveProjectMinutes(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  await q(
    `INSERT INTO meeting_project_notes (meeting_id, project_id, notes) VALUES ($1,$2,$3)
     ON CONFLICT (meeting_id, project_id) DO UPDATE SET notes = EXCLUDED.notes`, [mid, id(fd, "item_project"), s(fd, "notes")]);
  redirect(`${here(pid, mid)}?saved=1#p${id(fd, "item_project")}`);
}

/** Takes a project off the agenda of this meeting (its items and minutes here are removed too). */
export async function removeMeetingProject(fd: FormData) {
  const mid = id(fd, "id")!;
  const { pid } = await meetingScope(fd);
  await ownsMeeting(pid, mid);
  const project = id(fd, "item_project");
  await tx(async (c) => {
    await c.query("DELETE FROM meeting_items WHERE meeting_id = $1 AND project_id = $2", [mid, project]);
    await c.query("DELETE FROM meeting_project_notes WHERE meeting_id = $1 AND project_id = $2", [mid, project]);
  });
  refresh(pid, mid);
}
