"use server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { q, q1 } from "@/lib/db";
import { currentUser, projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity } from "@/lib/activity";

const ROLES = ["admin", "member", "follower"];

export async function addMember(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const back = `/projects/${pid}/team`;
  const role = ROLES.includes(s(fd, "role") ?? "") ? s(fd, "role")! : "member";
  let uid = id(fd, "user_id");
  const username = s(fd, "username")?.toLowerCase();
  if (!uid && username) {
    // create a new account for this person
    const name = s(fd, "name") ?? username;
    const pw = s(fd, "password") ?? "";
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail(back + "?add=1", "Username: 3 to 30 letters, numbers, dots or dashes");
    if (pw.length < 6) fail(back + "?add=1", "Password must be at least 6 characters");
    if (await q1("SELECT 1 FROM users WHERE lower(username) = $1", [username])) fail(back + "?add=1", "That username is already taken");
    uid = (await q1<{ id: number }>("INSERT INTO users (username, name, password_hash) VALUES ($1,$2,$3) RETURNING id", [username, name, await bcrypt.hash(pw, 10)]))!.id;
  }
  if (!uid) fail(back + "?add=1", "Pick a person or create a new account");
  await q("INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT (project_id, user_id) DO UPDATE SET role = excluded.role", [pid, uid, role]);
  await logActivity(pid, "team", uid, u.uid, "added to the team", role);
  redirect(`${back}?saved=1`);
}

export async function setRole(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const uid = id(fd, "user_id")!;
  const role = s(fd, "role") ?? "";
  if (!ROLES.includes(role)) throw new Error("Unknown role");
  if (uid === u.uid && role !== "admin" && u.role !== "ADMIN") fail(`/projects/${pid}/team`, "You can't remove your own admin role");
  await q("UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2", [pid, uid, role]);
  redirect(`/projects/${pid}/team?saved=1`);
}

export async function removeMember(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const uid = id(fd, "user_id")!;
  if (uid === u.uid && u.role !== "ADMIN") fail(`/projects/${pid}/team`, "You can't remove yourself");
  await q("DELETE FROM project_members WHERE project_id = $1 AND user_id = $2", [pid, uid]);
  await q("UPDATE tasks SET assignee_id = NULL WHERE project_id = $1 AND assignee_id = $2", [pid, uid]);
  await logActivity(pid, "team", uid, u.uid, "removed from the team", null);
  redirect(`/projects/${pid}/team?saved=1`);
}

export async function changeMyPassword(fd: FormData) {
  const u = await currentUser();
  const pid = id(fd, "project_id")!;
  const back = `/projects/${pid}/team`;
  if (!u) throw new Error("Not signed in");
  const row = await q1<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [u.uid]);
  const next = s(fd, "new") ?? "";
  if (!row || !(await bcrypt.compare(s(fd, "current") ?? "", row.password_hash))) fail(back + "?pw=1", "Current password is wrong");
  if (next.length < 6) fail(back + "?pw=1", "New password must be at least 6 characters");
  await q("UPDATE users SET password_hash = $2 WHERE id = $1", [u.uid, await bcrypt.hash(next, 10)]);
  redirect(`${back}?saved=1`);
}
