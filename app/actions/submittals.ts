"use server";
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { addNote, logActivity, nextNumber, purgeRecordData } from "@/lib/records";
import { SUBMITTAL_KINDS, SUBMITTAL_STATUSES } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

const label = (k: string) => SUBMITTAL_STATUSES.find((x) => x.key === k)?.label ?? k;

function fields(fd: FormData) {
  const kind = SUBMITTAL_KINDS.some(([k]) => k === s(fd, "kind")) ? s(fd, "kind") : "other";
  return [s(fd, "title"), s(fd, "spec_section"), kind, id(fd, "trade_id"), id(fd, "ball_in_court"), s(fd, "submit_by"), s(fd, "due_date"), s(fd, "required_on_site"), id(fd, "lead_time_days"), s(fd, "description")];
}

export async function createSubmittal(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/submittals?new=1`, t("A submittal needs a title"));
  const sid = await tx(async (c) => {
    const num = await nextNumber(c, "submittals", pid);
    return (await c.query<{ id: number }>(
      `INSERT INTO submittals (project_id, number, title, spec_section, kind, trade_id, ball_in_court, submit_by, due_date, required_on_site, lead_time_days, description, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [pid, num, ...f, u.uid])).rows[0].id;
  });
  await logActivity(pid, "submittal", sid, u.uid, "created submittal", String(f[0]));
  redirect(`/projects/${pid}/submittals/${sid}`);
}

export async function saveSubmittal(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, sid = id(fd, "id")!;
  await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/submittals/${sid}`, t("A submittal needs a title"));
  await q(
    `UPDATE submittals SET title=$3, spec_section=$4, kind=$5, trade_id=$6, ball_in_court=$7, submit_by=$8, due_date=$9, required_on_site=$10, lead_time_days=$11, description=$12, updated_at=now()
     WHERE id=$1 AND project_id=$2`, [sid, pid, ...f]);
  redirect(`/projects/${pid}/submittals/${sid}?saved=1`);
}

/** Move the submittal along: new status, who has the ball, and a comment for the history. */
export async function respondSubmittal(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, sid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const to = s(fd, "status") ?? "";
  if (!SUBMITTAL_STATUSES.some((x) => x.key === to)) throw new Error(t("Unknown status"));
  const ball = id(fd, "ball_in_court");
  await q("UPDATE submittals SET status=$3, ball_in_court=$4, updated_at=now() WHERE id=$1 AND project_id=$2", [sid, pid, to, ball]);
  await addNote(pid, "submittal", sid, u.uid, "event", t("Status → {label}", { label: t(label(to)) }));
  const body = s(fd, "body");
  if (body) await addNote(pid, "submittal", sid, u.uid, "comment", body);
  await logActivity(pid, "submittal", sid, u.uid, `submittal ${label(to).toLowerCase()}`, null);
  redirect(`/projects/${pid}/submittals/${sid}?saved=1`);
}

/** Resubmission after "revise and resubmit" or "rejected": next revision, open again. */
export async function newRevision(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, sid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const r = await q1<{ revision: number }>("UPDATE submittals SET revision = revision + 1, status = 'open', updated_at = now() WHERE id=$1 AND project_id=$2 RETURNING revision", [sid, pid]);
  if (r) await addNote(pid, "submittal", sid, u.uid, "event", t("Revision {n} submitted", { n: r.revision }));
  redirect(`/projects/${pid}/submittals/${sid}?saved=1`);
}

export async function deleteSubmittal(fd: FormData) {
  const pid = id(fd, "project_id")!, sid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await purgeRecordData("submittal", sid);
  await q("DELETE FROM submittals WHERE id = $1 AND project_id = $2", [sid, pid]);
  redirect(`/projects/${pid}/submittals?saved=1`);
}
