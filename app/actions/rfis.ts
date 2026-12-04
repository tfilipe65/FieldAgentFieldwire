"use server";
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, n, id } from "@/lib/form";
import { addNote, logActivity, nextNumber, purgeRecordData } from "@/lib/records";
import { RFI_STATUSES } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

const IMP = ["none", "yes", "tbd"];
const imp = (fd: FormData, k: string) => (IMP.includes(s(fd, k) ?? "") ? s(fd, k)! : "tbd");

function fields(fd: FormData) {
  return [
    s(fd, "subject"), s(fd, "question"), id(fd, "ball_in_court"), id(fd, "trade_id"), s(fd, "spec_section"), s(fd, "drawing_ref"), id(fd, "location_id"), s(fd, "due_date"),
    imp(fd, "cost_impact"), n(fd, "cost_amount"), imp(fd, "schedule_impact"), id(fd, "schedule_days"),
  ];
}

export async function createRfi(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/rfis?new=1`, t("An RFI needs a subject"));
  const rid = await tx(async (c) => {
    const num = await nextNumber(c, "rfis", pid);
    return (await c.query<{ id: number }>(
      `INSERT INTO rfis (project_id, number, subject, question, ball_in_court, trade_id, spec_section, drawing_ref, location_id, due_date, cost_impact, cost_amount, schedule_impact, schedule_days, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [pid, num, ...f, s(fd, "send") === "1" ? "open" : "draft", u.uid])).rows[0].id;
  });
  if (s(fd, "send") === "1") await addNote(pid, "rfi", rid, u.uid, "event", t("Status → {label}", { label: t("Open") }));
  await logActivity(pid, "rfi", rid, u.uid, "created RFI", String(f[0]));
  redirect(`/projects/${pid}/rfis/${rid}`);
}

export async function saveRfi(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, rid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/rfis/${rid}`, t("An RFI needs a subject"));
  const before = await q1<{ ball_in_court: number | null }>("SELECT ball_in_court FROM rfis WHERE id = $1 AND project_id = $2", [rid, pid]);
  await q(
    `UPDATE rfis SET subject=$3, question=$4, ball_in_court=$5, trade_id=$6, spec_section=$7, drawing_ref=$8, location_id=$9, due_date=$10,
       cost_impact=$11, cost_amount=$12, schedule_impact=$13, schedule_days=$14, updated_at=now() WHERE id=$1 AND project_id=$2`, [rid, pid, ...f]);
  if (before && before.ball_in_court !== f[2]) {
    const who = f[2] ? (await q1<{ name: string }>("SELECT name FROM users WHERE id = $1", [f[2]]))?.name : null;
    await addNote(pid, "rfi", rid, u.uid, "event", who ? t("Ball in court → {name}", { name: who }) : t("Ball in court cleared"));
  }
  redirect(`/projects/${pid}/rfis/${rid}?saved=1`);
}

/** draft→open (send), open→closed, closed/void→open (reopen), anything→void */
export async function setRfiStatus(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, rid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const to = s(fd, "status") ?? "";
  if (!RFI_STATUSES.some((x) => x.key === to)) throw new Error(t("Unknown status"));
  const back = `/projects/${pid}/rfis/${rid}`;
  const r = await q1<{ ball_in_court: number | null; created_by: number | null }>("SELECT ball_in_court, created_by FROM rfis WHERE id = $1 AND project_id = $2", [rid, pid]);
  if (!r) fail(`/projects/${pid}/rfis`, t("RFI not found"));
  if (to === "open" && !r.ball_in_court) fail(back, t("Choose who has the ball in court (who must answer) before sending"));
  await q("UPDATE rfis SET status=$3, closed_at = CASE WHEN $3 = 'closed' THEN now() ELSE NULL END, updated_at=now() WHERE id=$1 AND project_id=$2", [rid, pid, to]);
  await addNote(pid, "rfi", rid, u.uid, "event", t("Status → {label}", { label: t(RFI_STATUSES.find((x) => x.key === to)!.label) }));
  await logActivity(pid, "rfi", rid, u.uid, `RFI ${to}`, null);
  redirect(`${back}?saved=1`);
}

/** A response; when it is the official answer, the RFI is marked answered and the ball goes back to the person who raised it. */
export async function respondRfi(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, rid = id(fd, "id")!;
  const { u } = await projectAction(pid, "view"); // anyone on the project can respond, like messages
  const back = `/projects/${pid}/rfis/${rid}`;
  const body = s(fd, "body");
  if (!body) fail(back, t("Write the response first"));
  const official = s(fd, "official") === "1";
  if (official) {
    await projectAction(pid, "edit");
    const r = await q1<{ created_by: number | null }>("SELECT created_by FROM rfis WHERE id = $1 AND project_id = $2", [rid, pid]);
    await q("UPDATE rfis SET answered_at = now(), ball_in_court = COALESCE($3, ball_in_court), updated_at = now() WHERE id=$1 AND project_id=$2", [rid, pid, r?.created_by ?? null]);
    await logActivity(pid, "rfi", rid, u.uid, "answered RFI", null);
  }
  await addNote(pid, "rfi", rid, u.uid, official ? "official" : "comment", body);
  redirect(`${back}?saved=1`);
}

export async function deleteRfi(fd: FormData) {
  const pid = id(fd, "project_id")!, rid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await purgeRecordData("rfi", rid);
  await q("DELETE FROM rfis WHERE id = $1 AND project_id = $2", [rid, pid]);
  redirect(`/projects/${pid}/rfis?saved=1`);
}
