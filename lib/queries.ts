import "server-only";
import { q } from "./db";
import { today } from "./fmt";

export type Member = { id: number; username: string; name: string; role: string };
export type Loc = { id: number; parent_id: number | null; name: string; path: string; depth: number };
export type Cat = { id: number; name: string; color: string };
export type Tag = { id: number; name: string };

export type TaskRow = {
  id: number; number: number; title: string; description: string | null; status: string;
  category_id: number | null; assignee_id: number | null; location_id: number | null; sheet_id: number | null;
  pin_x: number | null; pin_y: number | null; start_date: string | null; end_date: string | null;
  manpower: number | null; cost: number | null; created_at: string; updated_at: string; completed_at: string | null;
  category: string | null; category_color: string | null; assignee: string | null; sheet_number: string | null;
  schedule_item_id: number | null; tags: string[] | null; checks: number; checks_done: number; photos: number; messages: number;
};

export async function members(projectId: number) {
  return q<Member>(
    `SELECT u.id, u.username, u.name, m.role FROM project_members m JOIN users u ON u.id = m.user_id
     WHERE m.project_id = $1 AND u.active ORDER BY u.name`, [projectId]);
}
/** Everyone who can be assigned: project members plus the account owners. */
export async function assignable(projectId: number) {
  return q<{ id: number; name: string }>(
    `SELECT u.id, u.name FROM users u WHERE u.active AND (u.role = 'ADMIN' OR EXISTS
       (SELECT 1 FROM project_members m WHERE m.project_id = $1 AND m.user_id = u.id AND m.role <> 'follower')) ORDER BY u.name`, [projectId]);
}
export async function categories(projectId: number) {
  return q<Cat>("SELECT id, name, color FROM categories WHERE project_id = $1 ORDER BY name", [projectId]);
}
export async function tagsOf(projectId: number) {
  return q<Tag>("SELECT id, name FROM tags WHERE project_id = $1 ORDER BY name", [projectId]);
}
/** Locations as a flat, depth-first list with a "Building › Floor › Room" path. */
export async function locations(projectId: number): Promise<Loc[]> {
  const rows = await q<{ id: number; parent_id: number | null; name: string }>(
    "SELECT id, parent_id, name FROM locations WHERE project_id = $1 ORDER BY sort, name", [projectId]);
  const out: Loc[] = [];
  const walk = (parent: number | null, depth: number, prefix: string) => {
    for (const r of rows.filter((x) => x.parent_id === parent)) {
      const path = prefix ? `${prefix} › ${r.name}` : r.name;
      out.push({ id: r.id, parent_id: r.parent_id, name: r.name, path, depth });
      walk(r.id, depth + 1, path);
    }
  };
  walk(null, 0, "");
  return out;
}
export function descendantIds(locs: Loc[], rootId: number): number[] {
  const out = [rootId];
  for (const l of locs) if (l.parent_id !== null && out.includes(l.parent_id) && !out.includes(l.id)) out.push(l.id);
  // second pass handles children listed before parents (rare, depth-first order makes one pass enough)
  return out;
}

export type TaskFilter = { status?: string; category?: string; assignee?: string; location?: string; tag?: string; q?: string; due?: string; sheet?: string };

/** Turns the URL's filter fields into a WHERE clause on `tasks t` (args start at $2; $1 is the project). */
export async function taskWhere(projectId: number, f: TaskFilter, uid: number) {
  const conds = ["t.project_id = $1"];
  const args: unknown[] = [projectId];
  const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
  const st = f.status ?? "open";
  if (st === "open") conds.push("t.status IN ('p1','p2','p3')");
  else if (st !== "all") {
    const list = st.split(",").filter((x) => ["p1", "p2", "p3", "completed", "verified"].includes(x));
    if (list.length) conds.push(`t.status = ANY(${add(list)})`);
  }
  if (f.category === "none") conds.push("t.category_id IS NULL");
  else if (f.category) conds.push(`t.category_id = ${add(Number(f.category))}`);
  if (f.assignee === "me") conds.push(`t.assignee_id = ${add(uid)}`);
  else if (f.assignee === "none") conds.push("t.assignee_id IS NULL");
  else if (f.assignee) conds.push(`t.assignee_id = ${add(Number(f.assignee))}`);
  if (f.location) conds.push(`t.location_id = ANY(${add(descendantIds(await locations(projectId), Number(f.location)))})`);
  if (f.tag) conds.push(`EXISTS (SELECT 1 FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = ${add(Number(f.tag))})`);
  if (f.sheet) conds.push(`t.sheet_id = ${add(Number(f.sheet))}`);
  if (f.due === "overdue") conds.push(`t.status IN ('p1','p2','p3') AND t.end_date < ${add(today())}`);
  if (f.q) {
    const p = add(`%${f.q}%`);
    conds.push(`(t.title ILIKE ${p} OR t.description ILIKE ${p} OR ('#' || t.number::text) = ${add(f.q)})`);
  }
  return { where: conds.join(" AND "), args };
}

export async function taskRows(where: string, args: unknown[], order = "t.number DESC") {
  return q<TaskRow>(
    `SELECT t.*, c.name AS category, c.color AS category_color, u.name AS assignee, s.number AS sheet_number,
       (SELECT array_agg(g.name ORDER BY g.name) FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.task_id = t.id) AS tags,
       (SELECT count(*)::int FROM task_checks k WHERE k.task_id = t.id) AS checks,
       (SELECT count(*)::int FROM task_checks k WHERE k.task_id = t.id AND k.done) AS checks_done,
       (SELECT count(*)::int FROM files f WHERE f.task_id = t.id) AS photos,
       (SELECT count(*)::int FROM messages m WHERE m.task_id = t.id) AS messages
     FROM tasks t LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN users u ON u.id = t.assignee_id
     LEFT JOIN plan_sheets s ON s.id = t.sheet_id
     WHERE ${where} ORDER BY ${order}`, args);
}

export type FileRow = {
  id: number; project_id: number; kind: string; folder: string | null; name: string; original_name: string;
  mime: string; bytes: number; task_id: number | null; taken_on: string | null; uploaded_at: string; uploaded_by_name: string | null;
};
export async function taskFiles(taskId: number) {
  return q<FileRow>(
    `SELECT f.*, u.name AS uploaded_by_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.task_id = $1 ORDER BY f.uploaded_at`, [taskId]);
}

export type SheetRow = {
  id: number; folder_id: number | null; number: string; title: string; version_no: number; file_id: number; mime: string;
  uploaded_at: string; pins: number; versions: number;
};

export async function sheetsOf(projectId: number) {
  return q<SheetRow>(
    `SELECT s.id, s.folder_id, s.number, s.title, v.version_no, v.file_id, f.mime, v.uploaded_at,
       (SELECT count(*)::int FROM tasks t WHERE t.sheet_id = s.id) AS pins,
       (SELECT count(*)::int FROM plan_versions x WHERE x.sheet_id = s.id) AS versions
     FROM plan_sheets s
     JOIN plan_versions v ON v.sheet_id = s.id AND v.version_no = (SELECT MAX(version_no) FROM plan_versions WHERE sheet_id = s.id)
     JOIN files f ON f.id = v.file_id
     WHERE s.project_id = $1 ORDER BY s.number`, [projectId]);
}

