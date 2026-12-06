import "server-only";
import { q, q1 } from "./db";
import { setupProject } from "./seed";
import { getLang } from "./i18n/server";
import { logActivity } from "./activity";

/** A new project made from its name alone (the owner is its admin); returns its id. */
export async function createProjectNamed(name: string, userId: number): Promise<number> {
  const p = (await q1<{ id: number }>("INSERT INTO projects (name) VALUES ($1) RETURNING id", [name]))!;
  await setupProject(p.id, await getLang());
  await q("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,'admin') ON CONFLICT DO NOTHING", [p.id, userId]);
  await logActivity(p.id, "project", p.id, userId, "created", name);
  return p.id;
}
