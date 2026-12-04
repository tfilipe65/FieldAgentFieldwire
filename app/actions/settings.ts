"use server";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { getT } from "@/lib/i18n/server";

const back = (pid: number, flag = "saved=1") => `/projects/${pid}/settings?${flag}`;

export async function addLocation(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const name = s(fd, "name");
  const parent = id(fd, "parent_id");
  if (!name) fail(back(pid, ""), t("A location needs a name"));
  if (parent && !(await q1("SELECT 1 FROM locations WHERE id = $1 AND project_id = $2", [parent, pid]))) fail(back(pid, ""), t("Parent location not found"));
  await q("INSERT INTO locations (project_id, parent_id, name, sort) SELECT $1, $2, $3, COALESCE(MAX(sort),0)+1 FROM locations WHERE project_id = $1", [pid, parent, name]);
  redirect(back(pid));
}
export async function renameLocation(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const name = s(fd, "name");
  if (name) await q("UPDATE locations SET name = $3 WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid, name]);
  redirect(back(pid));
}
export async function deleteLocation(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  await q("DELETE FROM locations WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]); // children go too; tasks lose the location
  redirect(back(pid));
}

export async function addCategory(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const name = s(fd, "name");
  const color = /^#[0-9a-f]{6}$/i.test(s(fd, "color") ?? "") ? s(fd, "color")! : "#6b7a90";
  if (!name) fail(back(pid, ""), t("A category needs a name"));
  await q("INSERT INTO categories (project_id, name, color) VALUES ($1,$2,$3) ON CONFLICT (project_id, name) DO UPDATE SET color = excluded.color", [pid, name, color]);
  redirect(back(pid));
}
export async function deleteCategory(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  await q("DELETE FROM categories WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(back(pid));
}

export async function addTag(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const name = s(fd, "name")?.replace(/^#/, "").toLowerCase().replace(/\s+/g, "-");
  if (name) await q("INSERT INTO tags (project_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", [pid, name]);
  redirect(back(pid));
}
export async function deleteTag(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  await q("DELETE FROM tags WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(back(pid));
}
