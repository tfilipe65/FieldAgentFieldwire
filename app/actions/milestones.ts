"use server";
import { redirect } from "next/navigation";
import { q, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id, ids } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

const base = (pid: number) => `/projects/${pid}/milestones`;

export async function saveMilestone(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const mid = id(fd, "id");
  const name = s(fd, "name"), due = s(fd, "due_date");
  if (!name || !due) { const { t: tr } = await getT(); fail(mid ? `${base(pid)}?edit=${mid}` : `${base(pid)}?new=1`, tr("A milestone needs a name and a date")); }
  const color = /^#[0-9a-fA-F]{6}$/.test(s(fd, "color") ?? "") ? s(fd, "color")! : "#8e4ec6";
  const completed = s(fd, "completed_on");
  const taskIds = ids(fd, "task_ids");
  const saved = await tx(async (c) => {
    let m = mid;
    if (m) {
      await c.query("UPDATE milestones SET name=$3, due_date=$4, completed_on=$5, color=$6, notes=$7 WHERE id=$1 AND project_id=$2", [m, pid, name, due, completed, color, s(fd, "notes")]);
    } else {
      m = (await c.query<{ id: number }>("INSERT INTO milestones (project_id, name, due_date, completed_on, color, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [pid, name, due, completed, color, s(fd, "notes")])).rows[0].id;
    }
    await c.query("DELETE FROM milestone_tasks WHERE milestone_id = $1", [m]);
    if (taskIds.length) await c.query("INSERT INTO milestone_tasks (milestone_id, task_id) SELECT $1, t.id FROM tasks t WHERE t.project_id = $2 AND t.id = ANY($3)", [m, pid, taskIds]);
    return m!;
  });
  if (!mid) await logActivity(pid, "milestone", saved, u.uid, "added milestone", name);
  redirect(`${base(pid)}?saved=1`);
}

export async function achieveMilestone(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const reopen = s(fd, "reopen") === "1";
  await q("UPDATE milestones SET completed_on = $3 WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid, reopen ? null : today()]);
  redirect(base(pid));
}

export async function deleteMilestone(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM milestones WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`${base(pid)}?saved=1`);
}
