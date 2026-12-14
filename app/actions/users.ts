"use server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { q, q1 } from "@/lib/db";
import { ownerAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { getT } from "@/lib/i18n/server";

const BACK = "/users";

/** A new account that belongs to no project yet; the owner adds the person to projects from each project's Team page. */
export async function createUser(fd: FormData) {
  const { t } = await getT();
  await ownerAction();
  const username = s(fd, "username")?.toLowerCase() ?? "";
  const name = s(fd, "name") ?? username;
  const pw = s(fd, "password") ?? "";
  const back = BACK + "?add=1";
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail(back, t("Username: 3 to 30 letters, numbers, dots or dashes"));
  if (pw.length < 4) fail(back, t("Password must be at least 4 characters"));
  if (await q1("SELECT 1 FROM users WHERE lower(username) = $1", [username])) fail(back, t("That username is already taken"));
  await q("INSERT INTO users (username, name, password_hash) VALUES ($1,$2,$3)", [username, name, await bcrypt.hash(pw, 10)]);
  redirect(`${BACK}?saved=1`);
}

/** The owner sets a new password for someone who forgot theirs. */
export async function resetPassword(fd: FormData) {
  const { t } = await getT();
  await ownerAction();
  const uid = id(fd, "user_id")!;
  const pw = s(fd, "password") ?? "";
  if (pw.length < 4) fail(`${BACK}?reset=${uid}`, t("New password must be at least 4 characters"));
  const r = await q("UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id", [uid, await bcrypt.hash(pw, 10)]);
  if (r.length === 0) fail(BACK, t("That account does not exist"));
  await unlock(uid);
  redirect(`${BACK}?saved=1&pwdone=${uid}`);
}

/** Disable = the person can no longer sign in and a session that is open stops at its next click. Nothing is deleted: enabling restores everything. */
/** Clears the wrong-password count and any lock for this account. */
async function unlock(uid: number) {
  await q("DELETE FROM login_failures WHERE username = (SELECT lower(username) FROM users WHERE id = $1)", [uid]);
}

/** The owner lifts a lock at once, without waiting the 15 minutes. */
export async function unlockUser(fd: FormData) {
  await ownerAction();
  await unlock(id(fd, "user_id")!);
  redirect(`${BACK}?saved=1`);
}

/** Deletes a disabled account for good. What the person wrote, uploaded or created stays, without their name; their place on every team goes. */
export async function deleteUser(fd: FormData) {
  const { t } = await getT();
  const me = await ownerAction();
  const uid = id(fd, "user_id")!;
  const x = await q1<{ role: string; active: boolean }>("SELECT role, active FROM users WHERE id = $1", [uid]);
  if (!x) fail(BACK, t("That account does not exist"));
  if (uid === me.uid || x.role === "ADMIN") fail(BACK, t("An account owner can't be deleted"));
  if (x.active) fail(BACK, t("Disable the account first, then delete it"));
  await unlock(uid);
  await q("DELETE FROM users WHERE id = $1", [uid]);
  redirect(`${BACK}?saved=1`);
}

export async function setUserActive(fd: FormData) {
  const { t } = await getT();
  const me = await ownerAction();
  const uid = id(fd, "user_id")!;
  const active = s(fd, "active") === "1";
  if (!active && uid === me.uid) fail(BACK, t("You can't disable your own account"));
  const r = await q("UPDATE users SET active = $2 WHERE id = $1 RETURNING id", [uid, active]);
  if (r.length === 0) fail(BACK, t("That account does not exist"));
  if (active) await unlock(uid);
  redirect(`${BACK}?saved=1`);
}
