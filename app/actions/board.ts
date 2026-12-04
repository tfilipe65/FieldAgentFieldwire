"use server";
import { q } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { statusOf } from "@/lib/status";
import { getT } from "@/lib/i18n/server";

const KEYS = ["p1", "p2", "p3", "completed", "verified"];

/** Drag-and-drop on the board: change one task's status. */
export async function moveTaskStatus(projectId: number, taskId: number, status: string) {
  const { u } = await projectAction(projectId, "edit");
  if (!KEYS.includes(status)) { const { t: tr } = await getT(); throw new Error(tr("Unknown status")); }
  await q(
    `UPDATE tasks SET status = $3, updated_at = now(),
       completed_at = CASE WHEN $3 IN ('completed','verified') THEN COALESCE(completed_at, now()) ELSE NULL END
     WHERE id = $1 AND project_id = $2`, [taskId, projectId, status]);
  await logActivity(projectId, "task", taskId, u.uid, "status", statusOf(status).label);
}
