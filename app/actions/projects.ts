"use server";
import fs from "fs";
import path from "path";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { currentUser, projectAction, requireUser } from "@/lib/auth";
import { dataDir } from "@/lib/data-dir";
import { getFileBuffer, removeFile, storageBackend } from "@/lib/storage";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { createSampleProject, setupProject, SAMPLE_NAME } from "@/lib/seed";
import { logActivity } from "@/lib/activity";
import { getLang, getT } from "@/lib/i18n/server";

export async function createProject(fd: FormData) {
  const { t } = await getT();
  const u = await requireUser();
  if (u.role !== "ADMIN") throw new Error(t("Only the account owner can create projects"));
  const name = s(fd, "name");
  if (!name) fail("/?new=1", t("Project name is required"));
  const p = await q1<{ id: number }>("INSERT INTO projects (name, code, address, description) VALUES ($1,$2,$3,$4) RETURNING id",
    [name, s(fd, "code"), s(fd, "address"), s(fd, "description")]);
  await setupProject(p!.id, await getLang());
  await q("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,'admin') ON CONFLICT DO NOTHING", [p!.id, u.uid]);
  await logActivity(p!.id, "project", p!.id, u.uid, "created", name);
  redirect(`/projects/${p!.id}`);
}

export async function loadSample() {
  const { t } = await getT();
  const u = await currentUser();
  if (!u || u.role !== "ADMIN") throw new Error(t("Only the account owner can load the sample project"));
  if (await q1("SELECT 1 FROM projects WHERE name = $1", [SAMPLE_NAME])) redirect("/");
  redirect(`/projects/${await createSampleProject(u.uid)}`);
}

export async function saveProject(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const name = s(fd, "name");
  if (!name) fail(`/projects/${pid}/settings`, t("Project name is required"));
  await q("UPDATE projects SET name=$2, code=$3, address=$4, description=$5 WHERE id=$1", [pid, name, s(fd, "code"), s(fd, "address"), s(fd, "description")]);
  await logActivity(pid, "project", pid, u.uid, "updated", "Project details");
  redirect(`/projects/${pid}/settings?saved=1`);
}

export async function archiveProject(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  await q("UPDATE projects SET archived = NOT archived WHERE id = $1", [pid]);
  redirect("/");
}

/**
 * Fail-safe before a project is deleted: everything that goes with it (every row that would be removed with it, found by following the
 * cascading foreign keys) and its uploaded files are copied to <data folder>\project-backups\<name> first. Returns the folder name.
 * When the copy cannot be written, the caller deletes nothing.
 */
async function snapshotProject(pid: number, name: string): Promise<string> {
  const dump: Record<string, Record<string, unknown>[]> = {};
  const seen = new Map<string, Set<string>>();
  const add = (table: string, rows: Record<string, unknown>[]) => {
    const keys = seen.get(table) ?? new Set<string>();
    seen.set(table, keys);
    const fresh: Record<string, unknown>[] = [];
    for (const r of rows) { const k = "id" in r ? String(r.id) : JSON.stringify(r); if (!keys.has(k)) { keys.add(k); fresh.push(r); } }
    (dump[table] ??= []).push(...fresh);
    return fresh;
  };
  const first = await q<Record<string, unknown>>("SELECT * FROM projects WHERE id = $1", [pid]);
  add("projects", first);
  const queue: [string, number[]][] = [["projects", [pid]]];
  while (queue.length) {
    const [table, ids] = queue.shift()!;
    const fks = await q<{ child: string; col: string }>(
      `SELECT c.conrelid::regclass::text AS child, a.attname AS col FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = $1::regclass AND c.confdeltype = 'c' AND array_length(c.conkey, 1) = 1`, [table]);
    for (const fk of fks) {
      const rows = await q<Record<string, unknown>>(`SELECT * FROM ${fk.child} WHERE ${fk.col} = ANY($1::int[])`, [ids]);
      const fresh = add(fk.child, rows);
      const newIds = fresh.filter((r) => typeof r.id === "number").map((r) => r.id as number);
      if (newIds.length) queue.push([fk.child, newIds]);
    }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const slug = name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "project";
  const folder = `${slug}-project${pid}-${stamp}`;
  const dir = path.join(dataDir(), "project-backups", folder);
  fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  const dataFile = path.join(dir, "data.json");
  fs.writeFileSync(dataFile, JSON.stringify({ project_id: pid, saved_at: new Date().toISOString(), tables: dump }, null, 1));
  // Local storage: the files are copied next to the data. Azure: they stay in the container (never copied onto the server);
  // deleting a project removes its blobs, which the container's soft delete keeps recoverable.
  if (storageBackend() === "local") {
    for (const f of (dump.files ?? [])) {
      const stored = String(f.stored_name ?? "");
      const bytes = stored ? await getFileBuffer(stored) : null;
      if (bytes) fs.writeFileSync(path.join(dir, "files", stored), bytes);
    }
  }
  if (!fs.existsSync(dataFile) || fs.statSync(dataFile).size === 0) throw new Error("The backup file was not written");
  return folder;
}

export async function deleteProject(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const p = await q1<{ name: string }>("SELECT name FROM projects WHERE id = $1", [pid]);
  const back = (msg: string) => fail(fd.get("from") === "home" ? `/?delete=${pid}` : `/projects/${pid}/settings`, msg);
  if (!p || (s(fd, "confirm") ?? "").trim().toLowerCase() !== p.name.trim().toLowerCase()) back(t("Type the project name exactly to confirm deleting it"));
  let backup: string;
  try { backup = await snapshotProject(pid, p!.name); } catch { back(t("Nothing was deleted: the backup copy could not be saved.")); }
  const files = await q<{ stored_name: string }>("SELECT stored_name FROM files WHERE project_id = $1", [pid]);
  await q("DELETE FROM projects WHERE id = $1", [pid]);
  for (const f of files) await removeFile(f.stored_name);
  console.log(`Project ${pid} (${p!.name}) deleted by user ${u.uid}; backup ${backup!}`);
  redirect(`/?deleted=${encodeURIComponent(p!.name)}`);
}
