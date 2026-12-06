import "server-only";
import type { Tx } from "./db";

/** The project an area names (by name or code), so an item of a company meeting is tagged with its project. */
export const PROJECT_OF = (area: string) => `(SELECT p.id FROM projects p WHERE lower(p.name) = lower(trim(${area})) OR lower(p.code) = lower(trim(${area})) ORDER BY p.archived, p.id LIMIT 1)`;

/** One minute item to create. */
export type NewItem = { project_id?: number | null; topic: string; area?: string | null; assignee_id?: number | null; due_date?: string | null; status?: string; notes?: string | null; kind?: "agenda" | "action" };

/** Creates a brand new minute item in a meeting: its number (#12) is the next free number in the meeting's series. */
export async function createItem(c: Tx, meetingId: number, it: NewItem): Promise<number> {
  const id = (await c.query<{ id: number }>(
    `INSERT INTO meeting_items (meeting_id, kind, topic, area, notes, assignee_id, due_date, status, closed_on, ref_no, project_id)
     SELECT $1::int, $2::text, $3::text, COALESCE((SELECT p.name FROM projects p WHERE p.id = $9::int), $4::text), $5::text, $6::int, $7::date, $8::text, CASE WHEN $8::text = 'closed' THEN CURRENT_DATE ELSE NULL END,
            COALESCE((SELECT MAX(i.ref_no) FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id
                       WHERE m.project_id IS NOT DISTINCT FROM me.project_id AND m.series IS NOT DISTINCT FROM me.series), 0) + 1,
            COALESCE(me.project_id, $9::int, ${PROJECT_OF("$4::text")})
       FROM meetings me WHERE me.id = $1
     RETURNING id`,
    [meetingId, it.kind ?? "action", it.topic, it.area ?? null, it.notes ?? null, it.assignee_id ?? null, it.due_date ?? null, it.status ?? "open", it.project_id ?? null])).rows[0].id;
  await c.query("UPDATE meeting_items SET item_key = id WHERE id = $1", [id]);
  return id;
}

/**
 * Loads the open items of the earlier meetings of the same series into a meeting. An item is picked up from the
 * LATEST earlier meeting it appeared in and only if it is not closed there; the copy keeps its number (#12) and its
 * thread, so it is the same item from week to week until somebody closes it. Items already in the meeting are left alone.
 * Returns how many items were loaded.
 */
export async function loadOpenItems(c: Tx, meetingId: number): Promise<number> {
  // the projects on the agenda of the meeting before this one stay on the agenda (their minutes start empty)
  await c.query(
    `INSERT INTO meeting_project_notes (meeting_id, project_id)
     SELECT $1, n.project_id FROM meeting_project_notes n
      WHERE n.meeting_id = (SELECT m.id FROM meetings m, meetings me WHERE me.id = $1 AND m.project_id IS NOT DISTINCT FROM me.project_id
                              AND m.series IS NOT DISTINCT FROM me.series AND m.id <> me.id AND (m.meeting_date, m.number) < (me.meeting_date, me.number)
                            ORDER BY m.meeting_date DESC, m.number DESC LIMIT 1)
     ON CONFLICT DO NOTHING`, [meetingId]);
  const r = await c.query<{ id: number }>(
    `WITH me AS (SELECT id, project_id, series, meeting_date, number FROM meetings WHERE id = $1),
     latest AS (
       SELECT DISTINCT ON (i.item_key) i.*
         FROM meeting_items i JOIN meetings m ON m.id = i.meeting_id, me
        WHERE m.project_id IS NOT DISTINCT FROM me.project_id AND m.series IS NOT DISTINCT FROM me.series AND m.id <> me.id
          AND (m.meeting_date, m.number) < (me.meeting_date, me.number)
        ORDER BY i.item_key, m.meeting_date DESC, m.number DESC, i.id DESC)
     INSERT INTO meeting_items (meeting_id, kind, topic, area, assignee_id, due_date, status, item_key, ref_no, carried_from, project_id)
     SELECT $1::int, l.kind, l.topic, l.area, l.assignee_id, l.due_date, l.status, l.item_key, l.ref_no, l.meeting_id, l.project_id
       FROM latest l
      WHERE l.status <> 'closed' AND NOT EXISTS (SELECT 1 FROM meeting_items x WHERE x.meeting_id = $1 AND x.item_key = l.item_key)
      ORDER BY l.area NULLS FIRST, l.ref_no
     RETURNING id`, [meetingId]);
  return r.rows.length;
}

/**
 * Turns pasted minutes into items. A line "SITE: Lote 1054 VDL" (or "Obra:" / "Area:") sets the area for the lines below it;
 * every other line is an item, with a leading "1-", "2." or "3)" taken off. Lines that only end in a colon ("Minutes:") are skipped.
 */
export function parseMinutes(text: string): { area: string | null; topic: string }[] {
  const out: { area: string | null; topic: string }[] = [];
  let area: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^(?:site|obra|area|área)\s*[:：]\s*(.+)$/i.exec(line);
    if (head) { area = head[1].trim(); continue; }
    if (/^[^:]{1,40}:$/.test(line)) continue;
    const numbered = /^\(?\d{1,3}\s*[-–—.):]\s*(.+)$/.exec(line);
    out.push({ area, topic: (numbered ? numbered[1] : line).trim() });
  }
  return out.filter((x) => x.topic);
}
