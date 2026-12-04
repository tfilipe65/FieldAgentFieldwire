"use server";
import { redirect } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { COMMON_TRADES } from "@/lib/controls";
import { logActivity } from "@/lib/activity";
import { purgeRecordData } from "@/lib/records";
import { getT } from "@/lib/i18n/server";

export async function saveTrade(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const tid = id(fd, "id");
  const base = `/projects/${pid}/trades`;
  const back = tid ? `${base}?edit=${tid}` : `${base}?new=1`;
  const name = s(fd, "name");
  if (!name) fail(back, t("Give the trade a name, for example Electrical"));
  const vals = [name, s(fd, "company"), s(fd, "contact"), s(fd, "phone"), s(fd, "email"), s(fd, "licence_no"), s(fd, "insurance_expiry"), fd.get("active") ? true : false, s(fd, "notes")];
  if (tid) {
    await q(`UPDATE trades SET name=$3, company=$4, contact=$5, phone=$6, email=$7, licence_no=$8, insurance_expiry=$9, active=$10, notes=$11 WHERE id=$1 AND project_id=$2`, [tid, pid, ...vals]);
  } else {
    await q(`INSERT INTO trades (project_id, name, company, contact, phone, email, licence_no, insurance_expiry, active, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [pid, ...vals]);
    await logActivity(pid, "trade", null, u.uid, "added trade", name);
  }
  redirect(`${base}?saved=1`);
}

export async function deleteTrade(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const tid = id(fd, "id")!;
  if (await q1("SELECT 1 FROM trades WHERE id = $1 AND project_id = $2", [tid, pid])) await purgeRecordData("trade", tid); // its documents and notes go with it
  await q("DELETE FROM trades WHERE id = $1 AND project_id = $2", [tid, pid]); // linked records keep working, they just lose the trade
  redirect(`/projects/${pid}/trades?saved=1`);
}

export async function addCommonTrades(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const { t } = await getT();
  for (const common of COMMON_TRADES) {
    const name = t(common); // stored in the user's language
    await q("INSERT INTO trades (project_id, name) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM trades WHERE project_id = $1 AND name = $2)", [pid, name]);
  }
  redirect(`/projects/${pid}/trades?saved=1`);
}
