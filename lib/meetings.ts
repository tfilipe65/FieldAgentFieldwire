import "server-only";
import { projectAction, companyAction, type User } from "./auth";
import { q, q1 } from "./db";
import { id } from "./form";
import { getT } from "./i18n/server";

/** Where a meeting lives: /projects/3/meetings/7, or /meetings/7 for the company's own meetings. */
export const meetingBase = (pid: number | null) => (pid ? `/projects/${pid}/meetings` : "/meetings");
export const meetingUrl = (pid: number | null, mid: number) => `${meetingBase(pid)}/${mid}`;

/** The project id of a meeting form (empty = a company meeting) and the check that the user may change it. */
export async function meetingScope(fd: FormData, need: "view" | "edit" = "edit"): Promise<{ pid: number | null; u: User }> {
  const pid = id(fd, "project_id");
  const { u } = pid ? await projectAction(pid, need) : await companyAction(need);
  return { pid, u };
}

export async function ownsMeeting(pid: number | null, mid: number) {
  if (!(await q1("SELECT 1 FROM meetings WHERE id = $1 AND project_id IS NOT DISTINCT FROM $2::int", [mid, pid]))) throw new Error((await getT()).t("Meeting not found"));
}

/** People who can be given an item: the project's editors, or everybody active for a company meeting. */
export async function peopleFor(pid: number | null) {
  return pid
    ? (await import("./queries")).assignable(pid)
    : q<{ id: number; name: string }>("SELECT id, name FROM users WHERE active ORDER BY name");
}
