import { currentUser, roleOn } from "@/lib/auth";
import { locations, taskRows, taskWhere } from "@/lib/queries";
import { statusOf } from "@/lib/status";
import { getT } from "@/lib/i18n/server";

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Spreadsheet export of the filtered task list (opens in Excel; UTF-8 with a BOM so accents survive).
export async function GET(req: Request, ctx: RouteContext<"/projects/[id]/reports/csv">) {
  const u = await currentUser();
  const { id } = await ctx.params;
  const { t: tr } = await getT();
  const pid = Number(id);
  if (!u || !Number.isInteger(pid) || !(await roleOn(u, pid))) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const f = { status: sp.get("status") || "all", category: sp.get("category") ?? "", assignee: sp.get("assignee") ?? "", location: sp.get("location") ?? "", tag: sp.get("tag") ?? "", due: sp.get("due") ?? "", q: "" };
  const { where, args } = await taskWhere(pid, f, u.uid);
  const [rows, locs] = await Promise.all([taskRows(where, args, "t.number"), locations(pid)]);
  const path = new Map(locs.map((l) => [l.id, l.path]));
  const head = [tr("Number"), tr("Name"), tr("Status"), tr("Category"), tr("Assigned to"), tr("Location"), tr("Tags"), tr("Start date"), tr("Due date"), tr("Manpower"), tr("Cost"), tr("Checklist done"), tr("Checklist total"), tr("Description")];
  const lines = [head.join(",")];
  for (const t of rows) {
    lines.push([t.number, t.title, tr(statusOf(t.status).label), t.category, t.assignee, t.location_id ? path.get(t.location_id) : "", (t.tags ?? []).join(" "),
      t.start_date, t.end_date, t.manpower, t.cost, t.checks_done, t.checks, t.description].map(esc).join(","));
  }
  return new Response("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tasks-project-${pid}.csv"` },
  });
}
