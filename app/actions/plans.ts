"use server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { filesDir } from "@/lib/data-dir";
import { fail } from "@/lib/fail";
import { s, id, safeBack } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n/core";

const KINDS = ["rect", "ellipse", "line", "arrow", "text", "pen"];
const SHEET_TYPES = /^(image\/(png|jpe?g|webp|gif|svg\+xml)|application\/pdf)$/;

async function storeUpload(projectId: number, f: File, uid: number, name: string) {
  const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
  const stored = crypto.randomUUID() + ext;
  fs.mkdirSync(filesDir(), { recursive: true });
  fs.writeFileSync(path.join(filesDir(), stored), Buffer.from(await f.arrayBuffer()));
  const r = await q1<{ id: number }>(
    `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, uploaded_by)
     VALUES ($1,'plan',$2,$3,$4,$5,$6,$7) RETURNING id`,
    [projectId, name, f.name, stored, f.type || "application/octet-stream", f.size, uid]);
  return r!.id;
}

function pickFile(fd: FormData, back: string, t: TFn) {
  const f = fd.get("file");
  if (!f || typeof f !== "object" || !("arrayBuffer" in f) || f.size === 0) fail(back, t("Choose a plan file"));
  if (!SHEET_TYPES.test(f.type)) fail(back, t("Plans can be PNG, JPG, WebP, SVG or PDF files"));
  if (f.size > 40 * 1024 * 1024) fail(back, t("That file is over 40 MB"));
  return f as File;
}

export async function createFolder(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const name = s(fd, "name");
  if (name) await q("INSERT INTO plan_folders (project_id, name, sort) SELECT $1, $2, COALESCE(MAX(sort),0)+1 FROM plan_folders WHERE project_id = $1", [pid, name]);
  redirect(`/projects/${pid}/plans?saved=1`);
}

export async function deleteFolder(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM plan_folders WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]); // sheets fall out into "No folder"
  redirect(`/projects/${pid}/plans?saved=1`);
}

export async function uploadSheet(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `/projects/${pid}/plans`;
  const f = pickFile(fd, back, t);
  const number = s(fd, "number") ?? f.name.replace(/\.[^.]+$/, "").slice(0, 20);
  const title = s(fd, "title") ?? number;
  const fileId = await storeUpload(pid, f, u.uid, `${number} ${title}`);
  const sheet = await q1<{ id: number }>("INSERT INTO plan_sheets (project_id, folder_id, number, title) VALUES ($1,$2,$3,$4) RETURNING id", [pid, id(fd, "folder_id"), number, title]);
  await q("INSERT INTO plan_versions (sheet_id, version_no, file_id, note, uploaded_by) VALUES ($1,1,$2,$3,$4)", [sheet!.id, fileId, s(fd, "note"), u.uid]);
  await logActivity(pid, "plan", sheet!.id, u.uid, "added plan", `${number} ${title}`);
  redirect(`${back}/${sheet!.id}`);
}

export async function uploadVersion(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const sid = id(fd, "sheet_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `/projects/${pid}/plans/${sid}`;
  const sheet = await q1<{ number: string; title: string }>("SELECT number, title FROM plan_sheets WHERE id = $1 AND project_id = $2", [sid, pid]);
  if (!sheet) fail(back, t("Sheet not found"));
  const f = pickFile(fd, back, t);
  const fileId = await storeUpload(pid, f, u.uid, `${sheet.number} ${sheet.title}`);
  const v = await q1<{ n: number }>("SELECT COALESCE(MAX(version_no),0)+1 AS n FROM plan_versions WHERE sheet_id = $1", [sid]);
  await q("INSERT INTO plan_versions (sheet_id, version_no, file_id, note, uploaded_by) VALUES ($1,$2,$3,$4,$5)", [sid, v!.n, fileId, s(fd, "note"), u.uid]);
  await logActivity(pid, "plan", sid, u.uid, "new plan version", `${sheet.number} v${v!.n}`);
  redirect(`${back}?saved=1`);
}

export async function saveSheet(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const sid = id(fd, "id")!;
  await projectAction(pid, "edit");
  const { t } = await getT();
  const number = s(fd, "number"), title = s(fd, "title");
  const back = safeBack(s(fd, "back"), `/projects/${pid}/plans/${sid}`);
  if (!number || !title) fail(back, t("Sheet number and title are required"));
  await q("UPDATE plan_sheets SET number=$3, title=$4, folder_id=$5 WHERE id=$1 AND project_id=$2", [sid, pid, number, title, id(fd, "folder_id")]);
  redirect(`${back}${back.includes("?") ? "&" : "?"}saved=1`);
}

export async function deleteSheet(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const sid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const files = await q<{ id: number; stored_name: string }>(
    "SELECT f.id, f.stored_name FROM files f JOIN plan_versions v ON v.file_id = f.id WHERE v.sheet_id = $1", [sid]);
  await q("DELETE FROM plan_sheets WHERE id = $1 AND project_id = $2", [sid, pid]); // pinned tasks keep existing, just unpinned (FK set null)
  await q("UPDATE tasks SET pin_x = NULL, pin_y = NULL WHERE project_id = $1 AND sheet_id IS NULL", [pid]);
  for (const f of files) {
    await q("DELETE FROM files WHERE id = $1", [f.id]);
    try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {}
  }
  await logActivity(pid, "plan", null, u.uid, "deleted plan", `Sheet ${sid}`);
  redirect(`/projects/${pid}/plans?saved=1`);
}

// ---------- markups & scale: called straight from the viewer ----------
export async function addMarkup(projectId: number, sheetId: number, kind: string, data: Record<string, unknown>, color: string) {
  const { u } = await projectAction(projectId, "edit");
  const { t } = await getT();
  if (!KINDS.includes(kind)) throw new Error(t("Unknown markup"));
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(t("Bad colour"));
  if (!(await q1("SELECT 1 FROM plan_sheets WHERE id = $1 AND project_id = $2", [sheetId, projectId]))) throw new Error(t("Sheet not found"));
  if (JSON.stringify(data).length > 60000) throw new Error(t("Markup too large"));
  await q("INSERT INTO plan_markups (sheet_id, kind, data, color, created_by) VALUES ($1,$2,$3,$4,$5)", [sheetId, kind, JSON.stringify(data), color, u.uid]);
}
export async function deleteMarkup(projectId: number, sheetId: number, markupId: number) {
  await projectAction(projectId, "edit");
  await q("DELETE FROM plan_markups WHERE id = $1 AND sheet_id IN (SELECT id FROM plan_sheets WHERE id = $2 AND project_id = $3)", [markupId, sheetId, projectId]);
}
export async function clearMarkups(projectId: number, sheetId: number) {
  await projectAction(projectId, "edit");
  await q("DELETE FROM plan_markups WHERE sheet_id IN (SELECT id FROM plan_sheets WHERE id = $1 AND project_id = $2)", [sheetId, projectId]);
}
export async function setScale(projectId: number, sheetId: number, widthsPerMetre: number | null) {
  await projectAction(projectId, "edit");
  const { t } = await getT();
  if (widthsPerMetre !== null && !(widthsPerMetre > 0 && isFinite(widthsPerMetre))) throw new Error(t("Bad scale"));
  await q("UPDATE plan_sheets SET scale_ppu = $3 WHERE id = $1 AND project_id = $2", [sheetId, projectId, widthsPerMetre]);
}
