"use server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { q1 } from "@/lib/db";
import { createSession, destroySession } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";

export async function login(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const u = await q1<{ id: number; username: string; password_hash: string; active: boolean }>(
    "SELECT id, username, password_hash, active FROM users WHERE lower(username) = $1", [username]);
  if (!u || !u.active || !(await bcrypt.compare(password, u.password_hash))) return { error: (await getT()).t("Wrong username or password") };
  await createSession({ uid: u.id, username: u.username });
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
