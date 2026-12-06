"use server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { filesDir } from "@/lib/data-dir";
import { fail } from "@/lib/fail";
import { s, n, id, ids, safeBack, withParam } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { statusOf } from "@/lib/status";
import { today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

const STATUS_KEYS = ["p1", "p2", "p3", "completed", "verified"];

async function tagIds(projectId: number, names: string[]) {
  const out: number[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/^#/, "").toLowerCase();
    if (!name) continue;
    const t = await q1<{ id: number }>(
      "INSERT INTO tags (project_id, name) VALUES ($1,$2) ON CONFLICT (project_id, name) DO UPDATE SET name = excluded.name RETURNING id", [projectId, name]);
    out.push(t!.id);
  }
  return out;
}

/** Shortcuts typed into a task name: "#urgent" adds a tag, "@maria" assigns. */
async function parseShortcuts(projectId: number, title: string) {
  const tags: string[] = [];
  const mentions: string[] = [];
  const clean = title.replace(/(^|\s)([#@])([\p{L}\p{N}_-]+)/gu, (_m, sp: string, sym: string, word: string) => {
    (sym === "#" ? tags : mentions).push(word);
    return sp;
  });
  let assignee: number | null = null;
  for (const m of mentions) {
    const u = await q1<{ id: number }>(
      `SELECT u.id FROM users u WHERE u.active AND (lower(u.username) = $2 OR lower(split_part(u.name, ' ', 1)) = $2)
         AND (u.role = 'ADMIN' OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = $1 AND pm.user_id = u.id)) LIMIT 1`, [projectId, m.toLowerCase()]);
    if (u) { assignee = u.id; break; }
  }
  return { title: clean.trim(), tags, assignee };
}

export async function createTask(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const back = safeBack(s(fd, "back"), `/projects/${pid}/tasks`);
  const raw = s(fd, "title");
  const { t: tr } = await getT();
  if (!raw) fail(back, tr("Give the task a name"));
  const sc = await parseShortcuts(pid, raw);
  if (!sc.title) fail(back, tr("Give the task a name"));
  const status = STATUS_KEYS.includes(s(fd, "status") ?? "") ? s(fd, "status")! : "p2";
  const tagNames = [...sc.tags, ...(s(fd, "tags") ?? "").split(/[,\s]+/)];
  const sheet = id(fd, "sheet_id");
  const taskId = await tx(async (c) => {
    const num = (await c.query<{ n: number }>("SELECT COALESCE(MAX(number),0)+1 AS n FROM tasks WHERE project_id = $1", [pid])).rows[0].n;
    const r = await c.query<{ id: number }>(
      `INSERT INTO tasks (project_id, number, title, description, status, category_id, assignee_id, location_id, sheet_id, pin_x, pin_y,
         start_date, end_date, created_by, completed_at, schedule_item_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [pid, num, sc.title, s(fd, "description"), status, id(fd, "category_id"), id(fd, "assignee_id") ?? sc.assignee, id(fd, "location_id"), sheet,
       sheet ? n(fd, "pin_x") : null, sheet ? n(fd, "pin_y") : null, s(fd, "start_date"), s(fd, "end_date"), u.uid,
       status === "completed" || status === "verified" ? new Date().toISOString() : null, id(fd, "schedule_item_id")]);
    return r.rows[0].id;
  });
  for (const t of await tagIds(pid, tagNames)) await q("INSERT INTO task_tags (task_id, tag_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [taskId, t]);
  await logActivity(pid, "task", taskId, u.uid, "created", sc.title);
  if (s(fd, "stay") === "1") redirect(withParam(back, "saved", "1"));
  redirect(`/projects/${pid}/tasks/${taskId}`);
}

export async function saveTask(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const tid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const back = `/projects/${pid}/tasks/${tid}`;
  const title = s(fd, "title");
  const { t: tr } = await getT();
  if (!title) fail(back, tr("A task needs a name"));
  const start = s(fd, "start_date"), end = s(fd, "end_date");
  if (start && end && end < start) fail(back, tr("The end date is before the start date"));
  await q(
    `UPDATE tasks SET title=$3, description=$4, category_id=$5, assignee_id=$6, location_id=$7, start_date=$8, end_date=$9,
       manpower=$10, cost=$11, schedule_item_id=$12, updated_at=now() WHERE id=$1 AND project_id=$2`,
    [tid, pid, title, s(fd, "description"), id(fd, "category_id"), id(fd, "assignee_id"), id(fd, "location_id"), start, end, n(fd, "manpower"), n(fd, "cost"), id(fd, "schedule_item_id")]);
  const tags = await tagIds(pid, (s(fd, "tags") ?? "").split(/[,\s]+/));
  await q("DELETE FROM task_tags WHERE task_id = $1", [tid]);
  for (const t of tags) await q("INSERT INTO task_tags (task_id, tag_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [tid, t]);
  const watchers = ids(fd, "watchers");
  await q("DELETE FROM task_watchers WHERE task_id = $1", [tid]);
  for (const w of watchers) await q("INSERT INTO task_watchers (task_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [tid, w]);
  await logActivity(pid, "task", tid, u.uid, "updated", title);
  redirect(`${back}?saved=1`);
}

export async function setTaskStatus(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const tid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const status = s(fd, "status") ?? "";
  if (!STATUS_KEYS.includes(status)) { const { t: tr } = await getT(); throw new Error(tr("Unknown status")); }
  await q(
    `UPDATE tasks SET status = $3, updated_at = now(),
       completed_at = CASE WHEN $3 IN ('completed','verified') THEN COALESCE(completed_at, now()) ELSE NULL END
     WHERE id = $1 AND project_id = $2`, [tid, pid, status]);
  await logActivity(pid, "task", tid, u.uid, "status", statusOf(status).label);
  redirect(safeBack(s(fd, "back"), `/projects/${pid}/tasks/${tid}?saved=1`));
}

export async function deleteTask(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const tid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const files = await q<{ stored_name: string }>("SELECT stored_name FROM files WHERE task_id = $1", [tid]);
  await q("DELETE FROM files WHERE task_id = $1", [tid]);
  await q("DELETE FROM tasks WHERE id = $1 AND project_id = $2", [tid, pid]);
  for (const f of files) { try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {} }
  await logActivity(pid, "task", null, u.uid, "deleted", `Task ${tid}`);
  redirect(`/projects/${pid}/tasks?saved=1`);
}

/** Called straight from the plan viewer when a pin is dragged. */
export async function movePin(projectId: number, taskId: number, x: number, y: number) {
  await projectAction(projectId, "edit");
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) { const { t: tr } = await getT(); throw new Error(tr("Pin is outside the sheet")); }
  await q("UPDATE tasks SET pin_x = $3, pin_y = $4, updated_at = now() WHERE id = $1 AND project_id = $2 AND sheet_id IS NOT NULL", [taskId, projectId, x, y]);
}

export async function removePin(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const tid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await q("UPDATE tasks SET sheet_id = NULL, pin_x = NULL, pin_y = NULL WHERE id = $1 AND project_id = $2", [tid, pid]);
  redirect(`/projects/${pid}/tasks/${tid}?saved=1`);
}

// ---------- checklists ----------
export async function addCheck(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  await projectAction(pid, "edit");
  const text = s(fd, "text");
  if (text) await q("INSERT INTO task_checks (task_id, text, sort) SELECT $1, $2, COALESCE(MAX(sort),0)+1 FROM task_checks WHERE task_id = $1", [tid, text]);
  redirect(`/projects/${pid}/tasks/${tid}?tab=checklist`);
}
export async function toggleCheck(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  await projectAction(pid, "edit");
  await q("UPDATE task_checks SET done = NOT done WHERE id = $1 AND task_id = $2", [id(fd, "id"), tid]);
  redirect(`/projects/${pid}/tasks/${tid}?tab=checklist`);
}
export async function deleteCheck(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM task_checks WHERE id = $1 AND task_id = $2", [id(fd, "id"), tid]);
  redirect(`/projects/${pid}/tasks/${tid}?tab=checklist`);
}

// ---------- messages ----------
export async function postMessage(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const tid = id(fd, "task_id");
  const { u } = await projectAction(pid, "view"); // followers may post messages
  const back = safeBack(s(fd, "back"), tid ? `/projects/${pid}/tasks/${tid}?tab=messages` : `/projects/${pid}/messages`);
  const body = s(fd, "body");
  if (body) {
    await q("INSERT INTO messages (project_id, task_id, user_id, body) VALUES ($1,$2,$3,$4)", [pid, tid, u.uid, body]);
    if (tid) await q("UPDATE tasks SET updated_at = now() WHERE id = $1 AND project_id = $2", [tid, pid]);
    await logActivity(pid, tid ? "task" : "message", tid, u.uid, "message", body.slice(0, 80));
  }
  redirect(back);
}
export async function deleteMessage(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u, role } = await projectAction(pid, "view");
  const mine = await q1<{ user_id: number }>("SELECT user_id FROM messages WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  if (mine && (mine.user_id === u.uid || role === "admin")) await q("DELETE FROM messages WHERE id = $1", [id(fd, "id")]);
  redirect(safeBack(s(fd, "back"), `/projects/${pid}/messages`));
}

// ---------- related tasks ----------
export async function relateTask(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  await projectAction(pid, "edit");
  const num = id(fd, "number");
  const other = num ? await q1<{ id: number }>("SELECT id FROM tasks WHERE project_id = $1 AND number = $2", [pid, num]) : null;
  if (!other) { const { t: tr } = await getT(); fail(`/projects/${pid}/tasks/${tid}?tab=related`, tr("No task with that number in this project")); }
  if (other.id !== tid) {
    await q("INSERT INTO task_relations (task_id, related_id) VALUES ($1,$2),($2,$1) ON CONFLICT DO NOTHING", [tid, other.id]);
  }
  redirect(`/projects/${pid}/tasks/${tid}?tab=related`);
}
export async function unrelateTask(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  await projectAction(pid, "edit");
  const o = id(fd, "related_id");
  await q("DELETE FROM task_relations WHERE (task_id = $1 AND related_id = $2) OR (task_id = $2 AND related_id = $1)", [tid, o]);
  redirect(`/projects/${pid}/tasks/${tid}?tab=related`);
}

// ---------- task photos & files ----------
export async function uploadTaskFiles(fd: FormData) {
  const pid = id(fd, "project_id")!, tid = id(fd, "task_id")!;
  const { u } = await projectAction(pid, "edit");
  const back = `/projects/${pid}/tasks/${tid}?tab=photos`;
  const files = fd.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  const { t: tr } = await getT();
  if (files.length === 0) fail(back, tr("Choose at least one file"));
  fs.mkdirSync(filesDir(), { recursive: true });
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) fail(back, tr("{name} is over the 25 MB limit", { name: f.name }));
    const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const stored = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(filesDir(), stored), Buffer.from(await f.arrayBuffer()));
    const mime = f.type || "application/octet-stream";
    await q(
      `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, task_id, taken_on, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [pid, mime.startsWith("image/") ? "photo" : "file", f.name.replace(/\.[^.]+$/, ""), f.name, stored, mime, f.size, tid, today(), u.uid]);
  }
  await logActivity(pid, "task", tid, u.uid, "photos", `${files.length} file(s) added`);
  redirect(back);
}
