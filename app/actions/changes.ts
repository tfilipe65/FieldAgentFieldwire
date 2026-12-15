"use server";
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, n, id } from "@/lib/form";
import { addNote, logActivity, nextNumber, purgeRecordData } from "@/lib/records";
import { CHANGE_REASONS, CHANGE_STATUSES, SCOPES } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

function fields(fd: FormData) {
  const reason = CHANGE_REASONS.some(([k]) => k === s(fd, "reason")) ? s(fd, "reason") : "other";
  const scope = SCOPES.some(([k]) => k === s(fd, "scope")) ? s(fd, "scope") : "tbd";
  return [s(fd, "title"), s(fd, "description"), reason, scope, id(fd, "trade_id"), id(fd, "rfi_id"), n(fd, "rom"), id(fd, "schedule_days"), s(fd, "due_date"), id(fd, "budget_line_id")];
}

export async function createChange(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/changes?new=1`, t("A variation needs a title"));
  const cid = await tx(async (c) => {
    const num = await nextNumber(c, "changes", pid);
    return (await c.query<{ id: number }>(
      `INSERT INTO changes (project_id, number, title, description, reason, scope, trade_id, rfi_id, rom, schedule_days, due_date, budget_line_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [pid, num, ...f, u.uid])).rows[0].id;
  });
  await logActivity(pid, "change", cid, u.uid, "created change event", String(f[0]));
  redirect(`/projects/${pid}/changes/${cid}`);
}

export async function saveChange(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  await projectAction(pid, "edit");
  const f = fields(fd);
  if (!f[0]) fail(`/projects/${pid}/changes/${cid}`, t("A variation needs a title"));
  await q(
    `UPDATE changes SET title=$3, description=$4, reason=$5, scope=$6, trade_id=$7, rfi_id=$8, rom=$9, schedule_days=$10, due_date=$11, budget_line_id=$12, updated_at=now()
     WHERE id=$1 AND project_id=$2 AND status <> 'approved'`, [cid, pid, ...f]);
  redirect(`/projects/${pid}/changes/${cid}?saved=1`);
}

export async function addChangeLine(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  await projectAction(pid, "edit");
  const back = `/projects/${pid}/changes/${cid}`;
  const desc = s(fd, "description");
  if (!desc) fail(back, t("Describe the line item"));
  const ok = await q1("SELECT 1 FROM changes WHERE id = $1 AND project_id = $2 AND status <> 'approved'", [cid, pid]);
  if (!ok) fail(back, t("An approved variation order is locked. Reopen it first."));
  await q("INSERT INTO change_lines (change_id, description, qty, unit, unit_cost) VALUES ($1,$2,$3,$4,$5)", [cid, desc, n(fd, "qty") ?? 1, s(fd, "unit"), n(fd, "unit_cost") ?? 0]);
  redirect(back);
}

export async function deleteChangeLine(fd: FormData) {
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM change_lines WHERE id = $1 AND change_id = (SELECT id FROM changes WHERE id = $2 AND project_id = $3 AND status <> 'approved')", [id(fd, "line"), cid, pid]);
  redirect(`/projects/${pid}/changes/${cid}`);
}

/** draft→pending (submit), pending→approved (becomes a change order), pending→rejected, anything→void, back to draft (reopen). */
export async function setChangeStatus(fd: FormData) {
  const { t } = await getT();
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const to = s(fd, "status") ?? "";
  if (!CHANGE_STATUSES.some((x) => x.key === to)) throw new Error(t("Unknown status"));
  const back = `/projects/${pid}/changes/${cid}`;
  if (to === "approved") {
    // approving and rejecting is the owner's decision, so only a project admin does it
    await projectAction(pid, "admin");
    // an approved variation goes into the budget through its budget code, so there must be one (when the project has a budget)
    const ch = await q1<{ budget_line_id: number | null }>("SELECT budget_line_id FROM changes WHERE id = $1 AND project_id = $2", [cid, pid]);
    if (ch && ch.budget_line_id === null && await q1("SELECT 1 FROM budget_lines WHERE project_id = $1 LIMIT 1", [pid]))
      fail(back, t("Choose a budget code before approving, so the variation reaches the budget."));
    await tx(async (c) => {
      const co = (await c.query<{ n: number }>("SELECT COALESCE(MAX(co_number),0)+1 AS n FROM changes WHERE project_id = $1", [pid])).rows[0].n;
      await c.query("UPDATE changes SET status='approved', co_number = COALESCE(co_number, $3), decided_at = now(), updated_at = now() WHERE id=$1 AND project_id=$2", [cid, pid, co]);
    });
  } else if (to === "rejected") {
    await projectAction(pid, "admin");
    await q("UPDATE changes SET status='rejected', decided_at = now(), updated_at=now() WHERE id=$1 AND project_id=$2", [cid, pid]);
  } else {
    await q("UPDATE changes SET status=$3, decided_at = NULL, updated_at=now() WHERE id=$1 AND project_id=$2", [cid, pid, to]);
  }
  const label = CHANGE_STATUSES.find((x) => x.key === to)!.label;
  await addNote(pid, "change", cid, u.uid, "event", t("Status → {label}", { label: t(label) }));
  const body = s(fd, "body");
  if (body) await addNote(pid, "change", cid, u.uid, "comment", body);
  await logActivity(pid, "change", cid, u.uid, `change ${label.toLowerCase()}`, null);
  redirect(`${back}?saved=1`);
}

export async function deleteChange(fd: FormData) {
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  await projectAction(pid, "edit");
  await purgeRecordData("change", cid);
  await q("DELETE FROM changes WHERE id = $1 AND project_id = $2", [cid, pid]);
  redirect(`/projects/${pid}/changes?saved=1`);
}
