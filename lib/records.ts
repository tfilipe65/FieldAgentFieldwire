import "server-only";
import fs from "fs";
import path from "path";
import { q, type Tx } from "./db";
import { filesDir } from "./data-dir";
import { logActivity } from "./activity";

export type RecordType = "rfi" | "submittal" | "change" | "safety" | "trade";
export type TradeOpt = { id: number; name: string; company: string | null; label: string; active: boolean };
export type Note = { id: number; kind: "comment" | "official" | "event"; body: string; created_at: string; user_id: number | null; by: string | null };

export async function tradesOf(projectId: number): Promise<TradeOpt[]> {
  const rows = await q<{ id: number; name: string; company: string | null; active: boolean }>(
    "SELECT id, name, company, active FROM trades WHERE project_id = $1 ORDER BY name, company", [projectId]);
  return rows.map((t) => ({ ...t, label: t.company ? `${t.name} · ${t.company}` : t.name }));
}

/** Next per-project number for RFI-1, SUB-1, CE-1 and so on. `table` is always a literal from our own code. */
export async function nextNumber(c: Tx, table: "rfis" | "submittals" | "changes" | "meetings" | "safety_entries", projectId: number) {
  return (await c.query<{ n: number }>(`SELECT COALESCE(MAX(number),0)+1 AS n FROM ${table} WHERE project_id = $1`, [projectId])).rows[0].n;
}

export async function recordNotes(type: RecordType, recordId: number) {
  return q<Note>(
    `SELECT n.id, n.kind, n.body, n.created_at, n.user_id, u.name AS by FROM record_notes n LEFT JOIN users u ON u.id = n.user_id
     WHERE n.record_type = $1 AND n.record_id = $2 ORDER BY n.created_at, n.id`, [type, recordId]);
}

export async function addNote(projectId: number, type: RecordType, recordId: number, userId: number | null, kind: Note["kind"], body: string) {
  await q("INSERT INTO record_notes (project_id, record_type, record_id, user_id, kind, body) VALUES ($1,$2,$3,$4,$5,$6)", [projectId, type, recordId, userId, kind, body]);
}

export type AttachRow = { id: number; name: string; original_name: string; mime: string; bytes: number; uploaded_at: string; by: string | null };
export async function recordFiles(type: RecordType, recordId: number) {
  return q<AttachRow>(
    `SELECT f.id, f.name, f.original_name, f.mime, f.bytes, f.uploaded_at, u.name AS by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.record_type = $1 AND f.record_id = $2 ORDER BY f.uploaded_at, f.id`, [type, recordId]);
}

/** Removes a record's files from disk and the database, and its comment thread. Call before deleting the record. */
export async function purgeRecordData(type: RecordType, recordId: number) {
  const files = await q<{ stored_name: string }>("SELECT stored_name FROM files WHERE record_type = $1 AND record_id = $2", [type, recordId]);
  await q("DELETE FROM files WHERE record_type = $1 AND record_id = $2", [type, recordId]);
  await q("DELETE FROM record_notes WHERE record_type = $1 AND record_id = $2", [type, recordId]);
  for (const f of files) { try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {} }
}

export { logActivity };

/** SQL for the money value of a change `c`: its line items, or the rough estimate until there are lines. */
export const CHANGE_AMOUNT = "COALESCE((SELECT SUM(l.qty * l.unit_cost) FROM change_lines l WHERE l.change_id = c.id), c.rom, 0)";
