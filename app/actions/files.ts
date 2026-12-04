"use server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { filesDir } from "@/lib/data-dir";
import { fail } from "@/lib/fail";
import { s, id, safeBack, withParam } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

const MAX = 25 * 1024 * 1024; // per-file size limit

/** Photos tab and Files tab uploads (task attachments have their own action). */
export async function uploadFiles(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  const wantPhoto = s(fd, "kind") === "photo";
  const files = fd.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  if (files.length === 0) fail(back, t("Choose at least one file"));
  fs.mkdirSync(filesDir(), { recursive: true });
  for (const f of files) {
    if (f.size > MAX) fail(back, t("{name} is over the 25 MB limit", { name: f.name }));
    const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const stored = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(filesDir(), stored), Buffer.from(await f.arrayBuffer()));
    const mime = f.type || "application/octet-stream";
    const kind = wantPhoto && mime.startsWith("image/") ? "photo" : "file";
    await q(
      `INSERT INTO files (project_id, kind, folder, name, original_name, stored_name, mime, bytes, taken_on, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [pid, kind, s(fd, "folder"), (files.length === 1 && s(fd, "name")) || f.name.replace(/\.[^.]+$/, ""), f.name, stored, mime, f.size, kind === "photo" ? (s(fd, "taken_on") ?? today()) : null, u.uid]);
  }
  await logActivity(pid, "file", null, u.uid, wantPhoto ? "added photos" : "added files", `${files.length} file(s)`);
  redirect(withParam(back, "saved", "1"));
}

export async function deleteFile(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const f = await q1<{ stored_name: string }>("SELECT stored_name FROM files WHERE id = $1 AND project_id = $2 AND kind <> 'plan'", [id(fd, "id"), pid]);
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  if (f) {
    await q("DELETE FROM files WHERE id = $1", [id(fd, "id")]);
    try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {}
  }
  redirect(withParam(back, "saved", "1"));
}

export async function renameFile(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const name = s(fd, "name");
  const back = safeBack(s(fd, "back"), `/projects/${pid}`);
  if (!name) fail(back, t("A file needs a name"));
  await q("UPDATE files SET name = $3, folder = $4 WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid, name, s(fd, "folder")]);
  redirect(withParam(back, "saved", "1"));
}
