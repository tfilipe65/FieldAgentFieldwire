"use server";
// Comments and attachments shared by RFIs, submittals, change events and safety entries.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { filesDir } from "@/lib/data-dir";
import { fail } from "@/lib/fail";
import { s, id, safeBack, withParam } from "@/lib/form";
import { addNote, type RecordType } from "@/lib/records";
import { today } from "@/lib/fmt";
import { TRADE_DOC_CATEGORIES } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

const TYPES: RecordType[] = ["rfi", "submittal", "change", "safety", "trade"];
const MAX = 25 * 1024 * 1024;

function recType(fd: FormData): RecordType {
  const ty = s(fd, "record_type") as RecordType | null;
  if (!ty || !TYPES.includes(ty)) throw new Error("Unknown record type");
  return ty;
}

export async function postRecordNote(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, rid = id(fd, "record_id")!;
  const { u } = await projectAction(pid, "view"); // followers may comment, like messages
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  const body = s(fd, "body");
  if (!body) fail(back, t("Write something first"));
  await addNote(pid, recType(fd), rid, u.uid, "comment", body);
  redirect(back);
}

export async function deleteRecordNote(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u, role } = await projectAction(pid, "view");
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  const n = await q1<{ user_id: number | null }>("SELECT user_id FROM record_notes WHERE id = $1 AND project_id = $2 AND kind <> 'event'", [id(fd, "id"), pid]);
  if (n && (n.user_id === u.uid || role === "admin")) await q("DELETE FROM record_notes WHERE id = $1", [id(fd, "id")]);
  redirect(back);
}

export async function uploadRecordFiles(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, rid = id(fd, "record_id")!;
  const { u } = await projectAction(pid, "edit");
  const type = recType(fd);
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  // a subcontractor's documents are filed under a category (plans, quotes, invoices...)
  const folder = type === "trade" && TRADE_DOC_CATEGORIES.includes(s(fd, "category") ?? "") ? s(fd, "category") : null;
  const files = fd.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  if (files.length === 0) fail(back, t("Choose at least one file"));
  fs.mkdirSync(filesDir(), { recursive: true });
  for (const f of files) {
    if (f.size > MAX) fail(back, t("{name} is over the 25 MB limit", { name: f.name }));
    const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const stored = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(filesDir(), stored), Buffer.from(await f.arrayBuffer()));
    const mime = f.type || "application/octet-stream";
    await q(
      `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, taken_on, uploaded_by, record_type, record_id, folder)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [pid, mime.startsWith("image/") ? "photo" : "file", f.name.replace(/\.[^.]+$/, ""), f.name, stored, mime, f.size, today(), u.uid, type, rid, folder]);
  }
  redirect(withParam(back, "saved", "1"));
}

export async function deleteRecordFile(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  const f = await q1<{ stored_name: string }>("SELECT stored_name FROM files WHERE id = $1 AND project_id = $2 AND record_type IS NOT NULL", [id(fd, "id"), pid]);
  if (f) {
    await q("DELETE FROM files WHERE id = $1", [id(fd, "id")]);
    try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {}
  }
  redirect(back);
}
