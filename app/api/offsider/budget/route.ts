import { NextResponse } from "next/server";
import { q } from "@/lib/db";

// The Offsider Estimator sends the cost of a job here, section by section. Nothing is changed in any project:
// the budget waits in the inbox until somebody on the Budget page chooses the project and imports it.
// Only the Estimator's own pages may call this (browsers send the Origin), and it must send the X-Offsider header,
// which forces the browser to ask first, so an ordinary web page cannot post to it.
const ALLOWED = [/^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/, /^tauri:\/\/localhost$/, /^https?:\/\/tauri\.localhost$/, /^https:\/\/offsider\.algarvebuilders\.net$/];
const ok = (origin: string | null) => !!origin && ALLOWED.some((r) => r.test(origin));
const cors = (origin: string | null): Record<string, string> => ok(origin)
  ? { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Headers": "content-type, x-offsider", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Private-Network": "true", Vary: "Origin" }
  : {};

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: ok(req.headers.get("origin")) ? 204 : 403, headers: cors(req.headers.get("origin")) });
}

/** The Estimator asks this first, to know SiteAgent is there. */
export async function GET(req: Request) {
  const origin = req.headers.get("origin");
  if (!ok(origin)) return NextResponse.json({ error: "origin" }, { status: 403 });
  return NextResponse.json({ app: "SiteAgent", accepts: "budget" }, { headers: cors(origin) });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const headers = cors(origin);
  if (!ok(origin) || req.headers.get("x-offsider") !== "1") return NextResponse.json({ error: "not allowed" }, { status: 403 });
  let body: { jobNo?: unknown; jobName?: unknown; lines?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400, headers }); }
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const money = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
  const rows = lines.slice(0, 1500).map((l) => {
    const r = l as { code?: unknown; description?: unknown; amount?: unknown; items?: unknown };
    // the breakup: the estimate lines the section total is made of (optional; older senders leave it out)
    const items = (Array.isArray(r.items) ? r.items : []).slice(0, 3000).map((x) => {
      const i = x as { code?: unknown; description?: unknown; unit?: unknown; qty?: unknown; rate?: unknown; amount?: unknown; group?: unknown; level?: unknown };
      return { code: String(i.code ?? "").trim().slice(0, 40), description: String(i.description ?? "").trim().slice(0, 300), unit: String(i.unit ?? "").trim().slice(0, 20), qty: money(i.qty), rate: money(i.rate), amount: money(i.amount) ?? 0, group: i.group === true, level: Number(i.level) === 1 ? 1 : 0 };
    }).filter((i) => i.code || i.description);
    return { code: String(r.code ?? "").trim().slice(0, 40), description: String(r.description ?? "").trim().slice(0, 200), amount: Math.round(Number(r.amount) * 100) / 100, items };
  }).filter((r) => (r.code || r.description) && Number.isFinite(r.amount));
  if (rows.length === 0) return NextResponse.json({ error: "no lines" }, { status: 400, headers });
  const row = await q<{ id: number }>("INSERT INTO budget_inbox (job_no, job_name, rows) VALUES ($1,$2,$3::jsonb) RETURNING id",
    [String(body.jobNo ?? "").slice(0, 60) || null, String(body.jobName ?? "").slice(0, 200) || null, JSON.stringify(rows)]);
  return NextResponse.json({ ok: true, id: row[0].id, lines: rows.length }, { headers });
}
