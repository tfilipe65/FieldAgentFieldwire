"use server";
// Minute items of a meeting: add, paste several, edit, change status, remove, and load the open items of earlier meetings.
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { ITEM_STATUSES } from "@/lib/controls";
import { createItem, loadOpenItems, parseMinutes } from "@/lib/minutes";
import { getT } from "@/lib/i18n/server";

const here = (pid: number, mid: number) => `/projects/${pid}/meetings/${mid}`;
const status = (fd: FormData) => (ITEM_STATUSES.some((x) => x.key === s(fd, "status")) ? s(fd, "status")! : "open");

async function owns(pid: number, mid: number) {
  if (!(await q1("SELECT 1 FROM meetings WHERE id = $1 AND project_id = $2", [mid, pid]))) throw new Error("Meeting not found");
}

export async function addMinuteItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), (await getT()).t("Describe the item"));
  await tx((c) => createItem(c, mid, { topic, area: s(fd, "area"), assignee_id: id(fd, "assignee_id"), due_date: s(fd, "due_date") }));
  redirect(`${here(pid, mid)}#items`);
}

/** Several items at once from pasted minutes ("SITE: Lote 1054 VDL" then "1- ..." lines). */
export async function addMinuteItemsFromText(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const items = parseMinutes(s(fd, "text") ?? "");
  if (items.length === 0) fail(here(pid, mid), (await getT()).t("Nothing to add: paste one item per line"));
  await tx(async (c) => { for (const it of items) await createItem(c, mid, it); });
  redirect(`${here(pid, mid)}?saved=1#items`);
}

export async function saveMinuteItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const topic = s(fd, "topic");
  if (!topic) fail(here(pid, mid), (await getT()).t("An item needs a description"));
  const st = status(fd);
  await q(
    `UPDATE meeting_items SET topic=$3, area=$4, notes=$5, assignee_id=$6, due_date=$7, status=$8,
       closed_on = CASE WHEN $8::text = 'closed' THEN COALESCE(closed_on, CURRENT_DATE) ELSE NULL END
     WHERE id=$1 AND meeting_id=$2`,
    [id(fd, "item"), mid, topic, s(fd, "area"), s(fd, "notes"), id(fd, "assignee_id"), s(fd, "due_date"), st]);
  redirect(`${here(pid, mid)}?saved=1#items`);
}

/** The quick status menu on each item. */
export async function setMinuteItemStatus(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  await q(
    `UPDATE meeting_items SET status = $3, closed_on = CASE WHEN $3::text = 'closed' THEN COALESCE(closed_on, CURRENT_DATE) ELSE NULL END WHERE id = $1 AND meeting_id = $2`,
    [id(fd, "item"), mid, status(fd)]);
}

export async function deleteMinuteItem(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  await q("DELETE FROM meeting_items WHERE id = $1 AND meeting_id = $2", [id(fd, "item"), mid]);
  redirect(`${here(pid, mid)}#items`);
}

/** Pulls in the open items of earlier meetings of the same series that are not in this meeting yet. */
export async function loadOpenMinuteItems(fd: FormData) {
  const pid = id(fd, "project_id")!, mid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await owns(pid, mid);
  const n = await tx((c) => loadOpenItems(c, mid));
  const { t } = await getT();
  if (n === 0) fail(here(pid, mid), t("No open items to load from earlier meetings"));
  redirect(`${here(pid, mid)}?saved=1#items`);
}
