"use server";
import fs from "fs";
import path from "path";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { currentUser, projectAction, requireUser } from "@/lib/auth";
import { filesDir } from "@/lib/data-dir";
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

export async function deleteProject(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const p = await q1<{ name: string }>("SELECT name FROM projects WHERE id = $1", [pid]);
  if (!p || s(fd, "confirm") !== p.name) fail(`/projects/${pid}/settings`, t("Type the project name exactly to confirm deleting it"));
  const files = await q<{ stored_name: string }>("SELECT stored_name FROM files WHERE project_id = $1", [pid]);
  await q("DELETE FROM projects WHERE id = $1", [pid]);
  for (const f of files) { try { fs.unlinkSync(path.join(filesDir(), f.stored_name)); } catch {} }
  redirect("/");
}
