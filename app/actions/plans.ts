"use server";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { getFileBuffer, maxPlanMb, putFile, removeFile, storeUpload as saveFile } from "@/lib/storage";
import { PDFDocument } from "pdf-lib";
import { fail } from "@/lib/fail";
import { s, id, safeBack } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n/core";
import { CAD_FILE } from "@/lib/cad/convert";
import { convertCad } from "@/lib/cad/run";

const KINDS = ["rect", "ellipse", "line", "arrow", "text", "pen"];
const SHEET_TYPES = /^(image\/(png|jpe?g|webp|gif|svg\+xml)|application\/pdf)$/;

async function storeUpload(projectId: number, f: File, uid: number, name: string, back: string, t: TFn) {
  const stored = await saveFile(f, back, t);
  const r = await q1<{ id: number }>(
    `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, uploaded_by)
     VALUES ($1,'plan',$2,$3,$4,$5,$6,$7) RETURNING id`,
    [projectId, name, f.name, stored, f.type || "application/octet-stream", f.size, uid]);
  return r!.id;
}

/**
 * The uploaded plan. A DWG, DXF or DWFX drawing is turned into a PDF here (every sheet a page), so everyone can open it
 * without CAD software; the original isn't kept.
 */
async function pickFile(fd: FormData, back: string, t: TFn): Promise<File> {
  const f = fd.get("file");
  if (!f || typeof f !== "object" || !("arrayBuffer" in f) || f.size === 0) fail(back, t("Choose a plan file"));
  const file = f as File;
  if (file.size > maxPlanMb() * 1024 * 1024) fail(back, t("That file is over {mb} MB", { mb: maxPlanMb() }));
  if (CAD_FILE.test(file.name)) {
    try {
      const { pdf } = await convertCad(Buffer.from(await file.arrayBuffer()), file.name);
      return new File([pdf as BlobPart], file.name.replace(/\.[^.]+$/, "") + ".pdf", { type: "application/pdf" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("NO_CONVERTER")) fail(back, t("DWG files can't be read on this computer. Upload a DXF, a DWFX or a PDF instead."));
      fail(back, t("This drawing could not be read: {why}", { why: msg }));
    }
  }
  if (!SHEET_TYPES.test(file.type)) fail(back, t("Plans can be PNG, JPG, WebP, SVG, PDF, DWG, DXF or DWFX files"));
  return file;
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
  const f = await pickFile(fd, back, t);
  const number = s(fd, "number") ?? f.name.replace(/\.[^.]+$/, "").slice(0, 20);
  const title = s(fd, "title") ?? number;
  const fileId = await storeUpload(pid, f, u.uid, `${number} ${title}`, back, t);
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
  const f = await pickFile(fd, back, t);
  const fileId = await storeUpload(pid, f, u.uid, `${sheet.number} ${sheet.title}`, back, t);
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
  const sheet = await q1<{ number: string; title: string }>("SELECT number, title FROM plan_sheets WHERE id = $1 AND project_id = $2", [sid, pid]);
  if (!sheet) redirect(`/projects/${pid}/plans`); // not this project's sheet (or already gone): touch nothing
  const files = await q<{ id: number; stored_name: string }>(
    "SELECT f.id, f.stored_name FROM files f JOIN plan_versions v ON v.file_id = f.id WHERE v.sheet_id = $1", [sid]);
  await q("DELETE FROM plan_sheets WHERE id = $1 AND project_id = $2", [sid, pid]); // pinned tasks keep existing, just unpinned (FK set null)
  await q("UPDATE tasks SET pin_x = NULL, pin_y = NULL WHERE project_id = $1 AND sheet_id IS NULL", [pid]);
  for (const f of files) {
    await q("DELETE FROM files WHERE id = $1", [f.id]);
    await removeFile(f.stored_name);
  }
  await logActivity(pid, "plan", null, u.uid, "deleted plan", `${sheet.number} ${sheet.title}`);
  redirect(`/projects/${pid}/plans?saved=1`);
}

/** Remove one wrong version of a sheet (an upload by mistake). The sheet's last remaining version can't be removed: delete the sheet instead. */
export async function deleteVersion(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const sid = id(fd, "sheet_id")!;
  const no = Number(fd.get("version_no"));
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `/projects/${pid}/plans/${sid}`;
  const sheet = await q1<{ number: string }>("SELECT number FROM plan_sheets WHERE id = $1 AND project_id = $2", [sid, pid]);
  if (!sheet) redirect(`/projects/${pid}/plans`);
  const count = await q1<{ n: number }>("SELECT count(*)::int AS n FROM plan_versions WHERE sheet_id = $1", [sid]);
  if ((count?.n ?? 0) < 2) fail(back, t("A sheet needs at least one version. Delete the whole sheet instead."));
  const v = await q1<{ file_id: number; stored_name: string }>(
    "SELECT v.file_id, f.stored_name FROM plan_versions v JOIN files f ON f.id = v.file_id WHERE v.sheet_id = $1 AND v.version_no = $2", [sid, no]);
  if (!v) redirect(back);
  await q("DELETE FROM plan_versions WHERE sheet_id = $1 AND version_no = $2", [sid, no]);
  await q("DELETE FROM files WHERE id = $1", [v.file_id]);
  await removeFile(v.stored_name);
  await logActivity(pid, "plan", sid, u.uid, "deleted plan version", `${sheet.number} v${no}`);
  redirect(`${back}?saved=1`);
}

/**
 * Take pages out of a PDF sheet (a set that came with sheets nobody needs). The pages that stay are copied into a new
 * PDF, so the file really gets smaller (just deleting pages leaves their drawings inside the file). The new file replaces
 * the version's old one. `pages` are 1-based. Returns an error text for the page to show, or `{ ok: true, left }`.
 */
export async function deletePdfPages(projectId: number, sheetId: number, versionNo: number, pages: number[]): Promise<{ ok: true; left: number; before: number; after: number } | { error: string }> {
  const { u } = await projectAction(projectId, "edit");
  const { t } = await getT();
  const v = await q1<{ file_id: number; stored_name: string; mime: string; original_name: string; name: string; bytes: number; number: string }>(
    `SELECT v.file_id, f.stored_name, f.mime, f.original_name, f.name, f.bytes, s.number
     FROM plan_versions v JOIN plan_sheets s ON s.id = v.sheet_id JOIN files f ON f.id = v.file_id
     WHERE s.id = $1 AND s.project_id = $2 AND v.version_no = $3`, [sheetId, projectId, versionNo]);
  if (!v) return { error: t("Sheet not found") };
  if (v.mime !== "application/pdf") return { error: t("This is not a PDF.") };
  const raw = await getFileBuffer(v.stored_name);
  if (!raw) return { error: t("File missing") };
  let src: PDFDocument;
  try { src = await PDFDocument.load(raw, { ignoreEncryption: true }); } catch { return { error: t("This PDF could not be read.") }; }
  const total = src.getPageCount();
  const drop = new Set(pages.filter((n) => Number.isInteger(n) && n >= 1 && n <= total));
  if (drop.size === 0) return { error: t("Choose the pages to delete.") };
  if (drop.size >= total) return { error: t("A PDF needs at least one page. Delete the whole sheet instead.") };
  const keep = Array.from({ length: total }, (_, i) => i).filter((i) => !drop.has(i + 1));
  const out = await PDFDocument.create();
  out.setProducer("SiteAgent");
  for (const pg of await out.copyPages(src, keep)) out.addPage(pg);
  const bytes = Buffer.from(await out.save());
  const stored = crypto.randomUUID() + ".pdf";
  try { await putFile(stored, bytes, "application/pdf", v.original_name); }
  catch (e) { console.error((e as Error).message); return { error: t("The file could not be saved to file storage. Nothing was changed: try again, or tell the administrator.") }; }
  const f = await q1<{ id: number }>(
    `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, uploaded_by)
     VALUES ($1,'plan',$2,$3,$4,'application/pdf',$5,$6) RETURNING id`, [projectId, v.name, v.original_name, stored, bytes.length, u.uid]);
  await q("UPDATE plan_versions SET file_id = $1 WHERE sheet_id = $2 AND version_no = $3", [f!.id, sheetId, versionNo]);
  await q("DELETE FROM files WHERE id = $1", [v.file_id]);
  await removeFile(v.stored_name);
  await logActivity(projectId, "plan", sheetId, u.uid, "deleted pages from plan", `${v.number} v${versionNo}: ${drop.size} of ${total} pages`);
  return { ok: true, left: keep.length, before: v.bytes, after: bytes.length };
}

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
