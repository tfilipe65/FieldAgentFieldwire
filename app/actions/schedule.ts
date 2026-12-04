"use server";
// The schedule (programme): rows with sub-tasks, dates, % complete; and the import from a programme file.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import type { ProgRow } from "@/lib/programme";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

async function fields(fd: FormData, back: string) {
  const { t } = await getT();
  const name = s(fd, "name");
  const milestone = fd.get("milestone") === "on";
  let start = s(fd, "start_date"), finish = milestone ? start : s(fd, "finish_date") ?? start;
  if (!name) fail(back, t("Give the task a name"));
  if (start && !ISO.test(start)) start = null;
  if (finish && !ISO.test(finish)) finish = start;
  if (start && finish && finish < start) fail(back, t("Finish can't be before start"));
  const pct = id(fd, "percent_complete") ?? 0;
  if (pct < 0 || pct > 100) fail(back, t("% complete must be between 0 and 100"));
  return { name: name!, start, finish, pct, milestone, resource: s(fd, "resource"), parent: id(fd, "parent_id"), sort: id(fd, "sort_order"), notes: s(fd, "notes") };
}

export async function createScheduleItem(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const base = `/projects/${pid}/schedule`;
  const v = await fields(fd, `${base}?new=1`);
  const sort = v.sort ?? ((await q1<{ n: number }>("SELECT COALESCE(MAX(sort_order),0)+10 AS n FROM schedule_items WHERE project_id = $1", [pid]))!.n);
  const r = await q1<{ id: number }>(
    `INSERT INTO schedule_items (project_id, parent_id, sort_order, name, start_date, finish_date, percent_complete, milestone, resource, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [pid, v.parent, sort, v.name, v.start, v.finish, v.pct, v.milestone, v.resource, v.notes]);
  await logActivity(pid, "schedule", r!.id, u.uid, "added to the schedule", v.name);
  redirect(`${base}?saved=1`);
}

export async function saveScheduleItem(fd: FormData) {
  const pid = id(fd, "project_id")!, iid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const base = `/projects/${pid}/schedule`;
  const v = await fields(fd, `${base}?edit=${iid}`);
  if (v.parent === iid) fail(`${base}?edit=${iid}`, (await getT()).t("A task can't be its own parent"));
  // a row cannot be put under one of its own sub-tasks
  if (v.parent) {
    const rows = await q<{ id: number; parent_id: number | null }>("SELECT id, parent_id FROM schedule_items WHERE project_id = $1", [pid]);
    const up = new Map(rows.map((r) => [r.id, r.parent_id]));
    for (let at: number | null | undefined = v.parent, n = 0; at && n < 100; at = up.get(at), n++)
      if (at === iid) fail(`${base}?edit=${iid}`, (await getT()).t("A task can't be put under one of its own sub-tasks"));
  }
  await q(
    `UPDATE schedule_items SET parent_id=$3, sort_order=COALESCE($4, sort_order), name=$5, start_date=$6, finish_date=$7, percent_complete=$8, milestone=$9, resource=$10, notes=$11
     WHERE id=$1 AND project_id=$2`, [iid, pid, v.parent, v.sort, v.name, v.start, v.finish, v.pct, v.milestone, v.resource, v.notes]);
  await logActivity(pid, "schedule", iid, u.uid, "updated the schedule", v.name);
  redirect(`${base}?saved=1`);
}

/** The % box on each row of the Gantt list. */
export async function setSchedulePercent(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const pct = Math.max(0, Math.min(100, id(fd, "percent_complete") ?? 0));
  await q("UPDATE schedule_items SET percent_complete = $3 WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid, pct]);
  revalidatePath(`/projects/${pid}/schedule`);
}

export async function deleteScheduleItem(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM schedule_items WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/schedule?saved=1`);
}

/** Step 2 of the import: build the schedule from the rows the person ticked. */
export async function importSchedule(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  let rows: ProgRow[] = [];
  try { rows = JSON.parse(String(fd.get("rows") ?? "[]")); } catch { rows = []; }
  const chosen = new Set(fd.getAll("pick").map(Number));
  let made = 0;
  await tx(async (c) => {
    if (fd.get("replace")) await c.query("DELETE FROM schedule_items WHERE project_id = $1", [pid]);
    let sort = (await c.query<{ n: number }>("SELECT COALESCE(MAX(sort_order),0) AS n FROM schedule_items WHERE project_id = $1", [pid])).rows[0].n;
    const stack: number[] = [];       // the open phase at each level
    for (let i = 0; i < Math.min(rows.length, 2000); i++) {
      const r = rows[i];
      const name = clean(r.name);
      const level = Math.max(1, Math.min(8, Math.trunc(Number(r.level) || 1)));
      if (!name) continue;
      // a phase is always created (its sub-tasks need it); a task only when ticked
      if (!r.summary && !chosen.has(i)) continue;
      const start = ISO.test(String(r.start)) ? r.start : null;
      const finish = r.milestone ? start : ISO.test(String(r.end)) ? r.end : start;
      stack.length = Math.min(stack.length, level - 1);
      const parent = level > 1 ? stack[level - 2] ?? null : null;
      sort += 10;
      const pct = typeof r.percent === "number" ? Math.max(0, Math.min(100, Math.round(r.percent))) : 0;
      const got = (await c.query<{ id: number }>(
        `INSERT INTO schedule_items (project_id, parent_id, sort_order, name, start_date, finish_date, percent_complete, milestone, resource)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [pid, parent, sort, name, r.summary ? null : start, r.summary ? null : finish, r.summary ? 0 : pct, !!r.milestone, r.resource ? clean(r.resource, 120) : null])).rows[0].id;
      if (r.summary) stack[level - 1] = got;
      else made++;
    }
    // phases that ended up with nothing under them are removed again
    await c.query(
      `DELETE FROM schedule_items p WHERE p.project_id = $1 AND p.start_date IS NULL AND p.milestone = false AND NOT EXISTS (SELECT 1 FROM schedule_items k WHERE k.parent_id = p.id)
         AND p.id IN (SELECT id FROM schedule_items WHERE project_id = $1 AND percent_complete = 0)`, [pid]);
  });
  await logActivity(pid, "schedule", null, u.uid, "imported programme", `${made}${s(fd, "filename") ? ` · ${s(fd, "filename")}` : ""}`);
  redirect(`/projects/${pid}/schedule?imported=${made}`);
}
