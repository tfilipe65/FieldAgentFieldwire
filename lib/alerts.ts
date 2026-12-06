import "server-only";
import { q } from "./db";
import type { User } from "./auth";

export type Alerts = { messages: number; tasks: number; meetings: number; rfis: number; submittals: number; changes: number };
export const SECTIONS = ["messages", "tasks", "meetings", "rfis", "submittals", "changes"] as const;
export const alertTotal = (a: Alerts) => a.messages + a.tasks + a.meetings + a.rfis + a.submittals + a.changes;
const none = (): Alerts => ({ messages: 0, tasks: 0, meetings: 0, rfis: 0, submittals: 0, changes: 0 });

/**
 * What is new for a person in each project since they last opened the section:
 * messages from other people, open tasks, meeting actions, RFIs and submittals waiting on them (the ball is in their court),
 * and changes waiting for a decision (for the people who approve: the owner and the project's admins).
 * The first time a section is looked at it counts from now, so a new person does not start with a pile of alerts.
 */
export async function alertsFor(u: User, projectIds: number[]): Promise<Map<number, Alerts>> {
  const out = new Map<number, Alerts>(projectIds.map((p) => [p, none()]));
  if (projectIds.length === 0) return out;
  await q(
    `INSERT INTO section_seen (user_id, project_id, section) SELECT $1, p, s FROM unnest($2::int[]) p, unnest($3::text[]) s ON CONFLICT DO NOTHING`,
    [u.uid, projectIds, [...SECTIONS]]);
  const add = (rows: { pid: number; n: number }[], key: keyof Alerts) => { for (const r of rows) { const a = out.get(r.pid); if (a) a[key] += r.n; } };
  add(await q<{ pid: number; n: number }>(
    `SELECT m.project_id AS pid, count(*)::int AS n FROM messages m
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = m.project_id AND s.section = 'messages'
      WHERE m.project_id = ANY($2) AND m.user_id IS DISTINCT FROM $1 AND m.created_at > s.seen_at GROUP BY 1`, [u.uid, projectIds]), "messages");
  add(await q<{ pid: number; n: number }>(
    `SELECT t.project_id AS pid, count(*)::int AS n FROM tasks t
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = t.project_id AND s.section = 'tasks'
      WHERE t.project_id = ANY($2) AND t.assignee_id = $1 AND t.status IN ('p1','p2','p3') AND t.updated_at > s.seen_at GROUP BY 1`, [u.uid, projectIds]), "tasks");
  add(await q<{ pid: number; n: number }>(
    `SELECT COALESCE(m.project_id, i.project_id) AS pid, count(*)::int AS n FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = COALESCE(m.project_id, i.project_id) AND s.section = 'meetings'
      WHERE COALESCE(m.project_id, i.project_id) = ANY($2) AND i.assignee_id = $1 AND i.status <> 'closed' AND i.carried_from IS NULL AND i.created_at > s.seen_at GROUP BY 1`, [u.uid, projectIds]), "meetings");
  add(await q<{ pid: number; n: number }>(
    `SELECT r.project_id AS pid, count(*)::int AS n FROM rfis r
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = r.project_id AND s.section = 'rfis'
      WHERE r.project_id = ANY($2) AND r.ball_in_court = $1 AND r.status = 'open' AND r.updated_at > s.seen_at GROUP BY 1`, [u.uid, projectIds]), "rfis");
  add(await q<{ pid: number; n: number }>(
    `SELECT r.project_id AS pid, count(*)::int AS n FROM submittals r
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = r.project_id AND s.section = 'submittals'
      WHERE r.project_id = ANY($2) AND r.ball_in_court = $1 AND r.status IN ('open','in_review','revise') AND r.updated_at > s.seen_at GROUP BY 1`, [u.uid, projectIds]), "submittals");
  add(await q<{ pid: number; n: number }>(
    `SELECT c.project_id AS pid, count(*)::int AS n FROM changes c
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = c.project_id AND s.section = 'changes'
      WHERE c.project_id = ANY($2) AND c.status = 'pending' AND c.created_by IS DISTINCT FROM $1 AND c.updated_at > s.seen_at
        AND ($3 = 'ADMIN' OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = c.project_id AND m.user_id = $1 AND m.role = 'admin')) GROUP BY 1`, [u.uid, projectIds, u.role]), "changes");
  return out;
}

/** New meeting actions given to the person in the company meetings (the production meeting). */
export async function companyAlerts(u: User): Promise<number> {
  await q("INSERT INTO section_seen (user_id, project_id, section) VALUES ($1, 0, 'meetings') ON CONFLICT DO NOTHING", [u.uid]);
  const r = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id
       JOIN section_seen s ON s.user_id = $1 AND s.project_id = 0 AND s.section = 'meetings'
      WHERE m.project_id IS NULL AND i.assignee_id = $1 AND i.status <> 'closed' AND i.carried_from IS NULL AND i.created_at > s.seen_at`, [u.uid]);
  return r[0]?.n ?? 0;
}
