import "server-only";
import { q } from "./db";

/** One line in the project activity feed. Never lets a logging failure break the action. */
export async function logActivity(projectId: number, entity: string, entityId: number | null, userId: number | null, action: string, detail?: string | null) {
  try {
    await q("INSERT INTO activity (project_id, entity, entity_id, user_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6)",
      [projectId, entity, entityId, userId, action, detail ?? null]);
  } catch {}
}
