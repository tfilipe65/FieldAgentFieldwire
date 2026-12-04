"use server";
// Safety (ledger and site safety reports) and the weather ledger.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redirect } from "next/navigation";
import { filesDir } from "@/lib/data-dir";
import { q, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, n, id } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { nextNumber } from "@/lib/records";
import { IMPACTS, SAFETY_KINDS, SEVERITIES, WEATHER } from "@/lib/controls";
import { today } from "@/lib/fmt";
import { getT } from "@/lib/i18n/server";

// ---------- safety ----------
export async function saveSafety(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const eid = id(fd, "id");
  const base = `/projects/${pid}/safety`;
  const back = eid ? `${base}?edit=${eid}` : `${base}?new=1`;
  const title = s(fd, "title"), date = s(fd, "entry_date");
  const kind = SAFETY_KINDS.find((k) => k.key === s(fd, "kind"));
  if (!title || !date || !kind) fail(back, t("Pick a type, a date and give it a title"));
  const sev = SEVERITIES.some((x) => x.key === s(fd, "severity")) ? s(fd, "severity") : null;
  const open = !!fd.get("follow_up");
  const vals = [date, kind.key, sev, title, s(fd, "description"), s(fd, "location"), id(fd, "trade_id"), s(fd, "people"), id(fd, "attendees"),
    !!fd.get("injury"), Math.max(0, id(fd, "lost_days") ?? 0), s(fd, "corrective_action"), open ? "open" : "closed"];
  if (eid) {
    await q(
      `UPDATE safety_entries SET entry_date=$3, kind=$4, severity=$5, title=$6, description=$7, location=$8, trade_id=$9, people=$10, attendees=$11, injury=$12, lost_days=$13,
         corrective_action=$14, status=$15, closed_on = CASE WHEN $15 = 'closed' THEN COALESCE(closed_on, $16::date) ELSE NULL END WHERE id=$1 AND project_id=$2`, [eid, pid, ...vals, today()]);
  } else {
    const sid = await tx(async (c) => {
      const num = await nextNumber(c, "safety_entries", pid);
      return (await c.query<{ id: number }>(
        `INSERT INTO safety_entries (project_id, number, entry_date, kind, severity, title, description, location, trade_id, people, attendees, injury, lost_days, corrective_action, status, reported_by, closed_on)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, CASE WHEN $15 = 'closed' THEN $3::date ELSE NULL END) RETURNING id`, [pid, num, ...vals, u.uid])).rows[0].id;
    });
    await logActivity(pid, "safety", sid, u.uid, `logged ${kind.label.toLowerCase()}`, title);
  }
  redirect(`${base}?saved=1`);
}

export async function closeSafety(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  const reopen = s(fd, "reopen") === "1";
  await q("UPDATE safety_entries SET status = $3, closed_on = $4 WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid, reopen ? "open" : "closed", reopen ? null : today()]);
  redirect(`/projects/${pid}/safety`);
}

export async function deleteSafety(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM safety_entries WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/safety?saved=1`);
}

// ---------- weather: one line per day, saving the same day again updates it ----------
export async function saveWeather(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const date = s(fd, "log_date");
  const cond = WEATHER.some((w) => w.key === s(fd, "conditions")) ? s(fd, "conditions")! : null;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !cond) fail(`/projects/${pid}/weather`, t("Pick a date and the conditions"));
  const impact = IMPACTS.some((x) => x.key === s(fd, "work_impact")) ? s(fd, "work_impact")! : "none";
  const hours = Math.min(24, Math.max(0, n(fd, "hours_lost") ?? 0));
  await q(
    `INSERT INTO weather_log (project_id, log_date, conditions, temp_high, temp_low, wind_kph, rain_mm, work_impact, hours_lost, notes, recorded_by, source, source_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (project_id, log_date) DO UPDATE SET conditions = excluded.conditions, temp_high = excluded.temp_high, temp_low = excluded.temp_low, wind_kph = excluded.wind_kph,
       rain_mm = excluded.rain_mm, work_impact = excluded.work_impact, hours_lost = excluded.hours_lost, notes = excluded.notes, recorded_by = excluded.recorded_by, source = excluded.source, source_url = excluded.source_url`,
    [pid, date, cond, n(fd, "temp_high"), n(fd, "temp_low"), n(fd, "wind_kph"), n(fd, "rain_mm"), impact, impact === "none" ? 0 : hours, s(fd, "notes"), u.uid, s(fd, "source"), /^https?:\/\//i.test(s(fd, "source_url") ?? "") ? s(fd, "source_url") : null]);
  redirect(`/projects/${pid}/weather?m=${date.slice(0, 7)}&saved=1`);
}

export async function deleteWeather(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "edit");
  await q("DELETE FROM weather_log WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  redirect(`/projects/${pid}/weather?saved=1`);
}

// ---------- site safety reports: uploaded documents, usually PDFs ----------
export async function uploadSafetyReports(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `/projects/${pid}/safety/reports`;
  const files = fd.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  if (files.length === 0) fail(back, t("Choose at least one file"));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(s(fd, "report_date") ?? "") ? s(fd, "report_date")! : today();
  fs.mkdirSync(filesDir(), { recursive: true });
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) fail(back, t("{name} is over the 25 MB limit", { name: f.name }));
    const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const stored = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(filesDir(), stored), Buffer.from(await f.arrayBuffer()));
    await q(
      `INSERT INTO files (project_id, kind, name, original_name, stored_name, mime, bytes, taken_on, uploaded_by, record_type)
       VALUES ($1,'file',$2,$3,$4,$5,$6,$7,$8,'safety_report')`,
      [pid, (files.length === 1 && s(fd, "name")) || f.name.replace(/\.[^.]+$/, ""), f.name, stored, f.type || "application/octet-stream", f.size, date, u.uid]);
  }
  await logActivity(pid, "safety", null, u.uid, "uploaded safety report", `${files.length} file(s)`);
  redirect(`${back}?saved=1`);
}
