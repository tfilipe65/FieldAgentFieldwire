"use server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { q, q1 } from "@/lib/db";
import { createSession, destroySession } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";

const MAX_TRIES = 4;
const LOCK_MINUTES = 15;

export async function login(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const { t } = await getT();
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  // Locked after too many wrong tries: even the right password is refused until the time is up (or the owner unlocks).
  // Counted per username, also for names that do not exist, so the message tells nobody which names are real.
  const key = username.slice(0, 60);
  const lock = await q1<{ mins: number }>(
    "SELECT CEIL(EXTRACT(EPOCH FROM (locked_until - now())) / 60)::int AS mins FROM login_failures WHERE username = $1 AND locked_until > now()", [key]);
  if (lock) return { error: tooMany(t, lock.mins) };
  const u = await q1<{ id: number; username: string; password_hash: string; active: boolean }>(
    "SELECT id, username, password_hash, active FROM users WHERE lower(username) = $1", [username]);
  if (!u || !u.active || !(await bcrypt.compare(password, u.password_hash))) {
    const f = await q1<{ fails: number }>(
      `INSERT INTO login_failures (username, fails, last_fail) VALUES ($1, 1, now())
       ON CONFLICT (username) DO UPDATE SET
         fails = CASE WHEN login_failures.last_fail < now() - interval '${LOCK_MINUTES} minutes' THEN 1 ELSE login_failures.fails + 1 END,
         last_fail = now()
       RETURNING fails`, [key]);
    await q("DELETE FROM login_failures WHERE last_fail < now() - interval '1 day'");
    if ((f?.fails ?? 0) >= MAX_TRIES) {
      await q(`UPDATE login_failures SET fails = 0, locked_until = now() + interval '${LOCK_MINUTES} minutes' WHERE username = $1`, [key]);
      return { error: tooMany(t, LOCK_MINUTES) };
    }
    return { error: t("Wrong username or password") };
  }
  await q("DELETE FROM login_failures WHERE username = $1", [key]);
  await createSession({ uid: u.id, username: u.username });
  redirect("/");
}

function tooMany(t: (k: string, v?: Record<string, string | number>) => string, mins: number) {
  return mins === 1 ? t("Too many wrong tries. Try again in 1 minute.") : t("Too many wrong tries. Try again in {n} minutes.", { n: mins });
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
