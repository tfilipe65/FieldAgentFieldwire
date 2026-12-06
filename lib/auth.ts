import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { cache } from "react";
import { q, q1 } from "./db";
import { BRAND } from "./brand";
import { getT } from "./i18n/server";
import type { Role } from "./status";

export const SESSION_COOKIE = BRAND.cookie;
const key = () => new TextEncoder().encode(process.env.AUTH_SECRET);

export type Session = { uid: number; username: string };
export type User = { uid: number; username: string; name: string; role: "ADMIN" | "USER" };

export async function createSession(s: Session) {
  const token = await new SignJWT(s).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("14d").sign(key());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 14,
  });
}
export async function destroySession() { (await cookies()).delete(SESSION_COOKIE); }

export async function verifyToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try { return (await jwtVerify(token, key())).payload as unknown as Session; } catch { return null; }
}

/** The signed-in user, re-read from the database on every request (so removing a user takes effect at once). */
export const currentUser = cache(async (): Promise<User | null> => {
  const s = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!s) return null;
  const u = await q1<{ id: number; username: string; name: string; role: "ADMIN" | "USER"; active: boolean }>(
    "SELECT id, username, name, role, active FROM users WHERE id = $1", [s.uid]);
  if (!u || !u.active) return null;
  return { uid: u.id, username: u.username, name: u.name, role: u.role };
});

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export type Project = { id: number; name: string; code: string | null; address: string | null; description: string | null; archived: boolean; created_at: string };
export type ProjectCtx = { u: User; p: Project; role: Role; canEdit: boolean; isAdmin: boolean };

/** The user's role on a project; the account owner is admin everywhere. null = no access. */
export async function roleOn(u: User, projectId: number): Promise<Role | null> {
  if (u.role === "ADMIN") return "admin";
  const r = await q1<{ role: Role }>("SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2", [projectId, u.uid]);
  return r?.role ?? null;
}

/** For pages: the project, the user, and what the user may do there (404 when there is no access). */
export async function projectPage(id: number | string): Promise<ProjectCtx> {
  const u = await requireUser();
  const pid = Number(id);
  const p = Number.isInteger(pid) ? await q1<Project>("SELECT * FROM projects WHERE id = $1", [pid]) : null;
  if (!p) notFound();
  const role = await roleOn(u, p.id);
  if (!role) notFound();
  return { u, p, role, canEdit: role !== "follower", isAdmin: role === "admin" };
}

/** For server actions: throws when the user may not do `need` on the project. */
export async function projectAction(projectId: number | null, need: "view" | "edit" | "admin" = "edit"): Promise<{ u: User; role: Role }> {
  const { t } = await getT();
  const u = await currentUser();
  if (!u) throw new Error(t("Not signed in"));
  if (projectId === null) throw new Error(t("No project"));
  const role = await roleOn(u, projectId);
  if (!role) throw new Error(t("You don't have access to this project"));
  if (need === "admin" && role !== "admin") throw new Error(t("Only a project admin can do that"));
  if (need === "edit" && role === "follower") throw new Error(t("Followers can't change things"));
  return { u, role };
}

export async function ownerAction(): Promise<User> {
  const u = await currentUser();
  if (!u || u.role !== "ADMIN") throw new Error((await getT()).t("Only the account owner can do that"));
  return u;
}

export async function projectsFor(u: User) {
  return q<Project & { open_tasks: number; plans: number; members: number }>(
    `SELECT p.*,
       (SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.status IN ('p1','p2','p3')) AS open_tasks,
       (SELECT count(*)::int FROM plan_sheets s WHERE s.project_id = p.id) AS plans,
       (SELECT count(*)::int FROM project_members m WHERE m.project_id = p.id) AS members
     FROM projects p
     WHERE ($1 = 'ADMIN' OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $2))
     ORDER BY p.archived, p.name`, [u.role, u.uid]);
}

/** Company-wide pages (the production meetings): any signed-in user sees them; admins and editors of any project change them. */
export async function companyPage(): Promise<{ u: User; canEdit: boolean }> {
  const u = await requireUser();
  return { u, canEdit: await companyCanEdit(u) };
}
async function companyCanEdit(u: User) {
  return u.role === "ADMIN" || !!(await q1("SELECT 1 FROM project_members WHERE user_id = $1 AND role <> 'follower' LIMIT 1", [u.uid]));
}
export async function companyAction(need: "view" | "edit" = "edit"): Promise<{ u: User }> {
  const { t } = await getT();
  const u = await currentUser();
  if (!u) throw new Error(t("Not signed in"));
  if (need === "edit" && !(await companyCanEdit(u))) throw new Error(t("Followers can't change things"));
  return { u };
}
