"use server";
import { q } from "@/lib/db";
import { requireUser, roleOn } from "@/lib/auth";
import { SECTIONS } from "@/lib/alerts";

/** The person has opened a section: everything in it up to now counts as seen (project 0 = the company meetings). */
export async function markSeen(projectId: number, section: string) {
  const u = await requireUser();
  if (!(SECTIONS as readonly string[]).includes(section)) return;
  if (projectId !== 0 && !(await roleOn(u, projectId))) return;
  await q(
    `INSERT INTO section_seen (user_id, project_id, section, seen_at) VALUES ($1,$2,$3, now())
     ON CONFLICT (user_id, project_id, section) DO UPDATE SET seen_at = now()`, [u.uid, projectId, section]);
}
