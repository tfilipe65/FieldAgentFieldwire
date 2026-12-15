"use server";
// The budget: lines by cost code, modifications, costs, and the import of the original budget from a spreadsheet.
import { redirect } from "next/navigation";
import { q, q1, tx } from "@/lib/db";
import { projectAction } from "@/lib/auth";
import { fail } from "@/lib/fail";
import { s, id } from "@/lib/form";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";
import { ProgrammeError, readTables } from "@/lib/programme";
import fs from "fs";
import path from "path";
import { dataDir } from "@/lib/data-dir";

const base = (pid: number) => `/projects/${pid}/budget`;
const KINDS = ["committed", "direct", "pending"];

export async function addBudgetLine(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const { t } = await getT();
  const code = s(fd, "code"), desc = s(fd, "description");
  if (!code || !desc) fail(`${base(pid)}?new=line`, t("A budget line needs a code and a description"));
  if (await q1("SELECT 1 FROM budget_lines WHERE project_id = $1 AND lower(code) = lower($2)", [pid, code])) fail(`${base(pid)}?new=line`, t("There is already a budget line with that code"));
  const r = await q1<{ id: number }>("INSERT INTO budget_lines (project_id, code, description, original_amount, source) VALUES ($1,$2,$3,$4,'manual') RETURNING id", [pid, code, desc, await parseMoney(s(fd, "original_amount")) ?? 0]);
  await logActivity(pid, "budget", r!.id, u.uid, "added budget line", `${code} ${desc}`);
  redirect(`${base(pid)}?saved=1`);
}

export async function saveBudgetLine(fd: FormData) {
  const pid = id(fd, "project_id")!, lid = id(fd, "id")!;
  const { u } = await projectAction(pid, "admin");
  const { t } = await getT();
  const code = s(fd, "code"), desc = s(fd, "description");
  if (!code || !desc) fail(`${base(pid)}?edit=${lid}`, t("A budget line needs a code and a description"));
  if (await q1("SELECT 1 FROM budget_lines WHERE project_id = $1 AND lower(code) = lower($2) AND id <> $3", [pid, code, lid])) fail(`${base(pid)}?edit=${lid}`, t("There is already a budget line with that code"));
  await q("UPDATE budget_lines SET code=$3, description=$4, original_amount=$5, manual_ftc=$6 WHERE id=$1 AND project_id=$2", [lid, pid, code, desc, await parseMoney(s(fd, "original_amount")) ?? 0, await parseMoney(s(fd, "manual_ftc"))]);
  await logActivity(pid, "budget", lid, u.uid, "edited budget line", `${code} ${desc}`);
  redirect(`${base(pid)}?saved=1`);
}

/**
 * Fail-safe before anything of the budget is deleted: a copy of what is about to go (lines, breakup, variations, costs) is written to
 * <data folder>\budget-backups first. When the copy cannot be written, nothing is deleted. Returns the file name.
 */
async function snapshotBudget(pid: number, lineId: number | null): Promise<string> {
  const where = lineId === null ? "project_id = $1" : "project_id = $1 AND id = $2";
  const args = lineId === null ? [pid] : [pid, lineId];
  const lines = await q<Record<string, unknown> & { id: number }>(`SELECT * FROM budget_lines WHERE ${where} ORDER BY sort_order, id`, args);
  const ids = lines.map((l) => l.id);
  const [items, mods, costs] = ids.length === 0 ? [[], [], []] : await Promise.all([
    q("SELECT * FROM budget_items WHERE line_id = ANY($1::int[]) ORDER BY line_id, sort_order, id", [ids]),
    q("SELECT * FROM budget_mods WHERE line_id = ANY($1::int[]) ORDER BY id", [ids]),
    q("SELECT * FROM cost_entries WHERE line_id = ANY($1::int[]) ORDER BY id", [ids]),
  ]);
  const dir = path.join(dataDir(), "budget-backups");
  fs.mkdirSync(dir, { recursive: true });
  const name = `budget-project${pid}${lineId === null ? "" : `-line${lineId}`}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify({ project_id: pid, saved_at: new Date().toISOString(), lines, items, mods, costs }, null, 1));
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new Error("The backup file was not written");
  return name;
}

export async function deleteBudgetLine(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const { t } = await getT();
  const lid = id(fd, "id");
  const row = await q1<{ code: string; description: string }>("SELECT code, description FROM budget_lines WHERE id = $1 AND project_id = $2", [lid, pid]);
  if (row) {
    try { await snapshotBudget(pid, lid); } catch { fail(`${base(pid)}?edit=${lid}`, t("Nothing was deleted: the backup copy could not be saved.")); }
    await q("DELETE FROM budget_lines WHERE id = $1 AND project_id = $2", [lid, pid]);
    await logActivity(pid, "budget", null, u.uid, "deleted budget line", `${row.code} ${row.description}`);
  }
  redirect(`${base(pid)}?saved=1`);
}

/** Starts the budget again: every line of the project goes, with its breakup, variations and costs. Needs the typed word, and a backup copy is saved first. */
export async function clearBudget(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const { t } = await getT();
  const word = (s(fd, "confirm_word") ?? "").trim().toLowerCase();
  if (word !== "delete" && word !== t("DELETE").toLowerCase()) fail(`${base(pid)}?clear=1`, t("Nothing was deleted: the word was not typed."));
  const n = await q1<{ n: number }>("SELECT count(*)::int AS n FROM budget_lines WHERE project_id = $1", [pid]);
  if (!n || n.n === 0) redirect(base(pid));
  let backup: string;
  try { backup = await snapshotBudget(pid, null); } catch { fail(`${base(pid)}?clear=1`, t("Nothing was deleted: the backup copy could not be saved.")); }
  await q("DELETE FROM budget_lines WHERE project_id = $1", [pid]); // the breakup, variations and costs follow (cascade); changes keep, unlinked
  await logActivity(pid, "budget", null, u.uid, "cleared the budget", `${n.n} (${backup})`);
  redirect(`${base(pid)}?cleared=1`);
}

/** Money added to a line (plus) or taken from it (minus). */
export async function addBudgetMod(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `${base(pid)}?tab=mods&new=mod`;
  const line = id(fd, "line_id"), amount = await parseMoney(s(fd, "amount"));
  if (!line || !amount) fail(back, t("Choose the line and type an amount (plus or minus)"));
  const row = await q1<{ code: string }>("SELECT code FROM budget_lines WHERE id = $1 AND project_id = $2", [line, pid]);
  if (!row) fail(back, t("Choose the line and type an amount (plus or minus)"));
  await q("INSERT INTO budget_mods (project_id, line_id, amount, reason, mod_date, created_by) VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6)", [pid, line, amount, s(fd, "reason"), s(fd, "mod_date"), u.uid]);
  await logActivity(pid, "budget", line, u.uid, "variation", `${row!.code}: ${amount! > 0 ? "+" : ""}${amount}`);
  redirect(`${base(pid)}?tab=mods&saved=1`);
}

/** Moves money from one line to another: two entries that belong together. */
export async function transferBudget(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `${base(pid)}?tab=mods&new=transfer`;
  const from = id(fd, "from_id"), to = id(fd, "to_id"), amount = await parseMoney(s(fd, "amount"));
  if (!from || !to || from === to || !amount || amount <= 0) fail(back, t("Choose two different lines and an amount above zero"));
  const codes = await q<{ id: number; code: string }>("SELECT id, code FROM budget_lines WHERE project_id = $1 AND id IN ($2, $3)", [pid, from, to]);
  if (codes.length !== 2) fail(back, t("Choose two different lines and an amount above zero"));
  await tx(async (c) => {
    const first = (await c.query<{ id: number }>("INSERT INTO budget_mods (project_id, line_id, amount, reason, mod_date, created_by) VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6) RETURNING id", [pid, from, -amount!, s(fd, "reason"), s(fd, "mod_date"), u.uid])).rows[0].id;
    await c.query("INSERT INTO budget_mods (project_id, line_id, amount, reason, mod_date, created_by, transfer_id) VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,$7)", [pid, to, amount, s(fd, "reason"), s(fd, "mod_date"), u.uid, first]);
    await c.query("UPDATE budget_mods SET transfer_id = $1 WHERE id = $1", [first]);
  });
  const code = (i: number | null) => codes.find((x) => x.id === i)?.code;
  await logActivity(pid, "budget", from, u.uid, "budget transfer", `${code(from)} → ${code(to)}: ${amount}`);
  redirect(`${base(pid)}?tab=mods&saved=1`);
}

export async function deleteBudgetMod(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const m = await q1<{ transfer_id: number | null }>("SELECT transfer_id FROM budget_mods WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  if (m) {
    if (m.transfer_id) await q("DELETE FROM budget_mods WHERE project_id = $1 AND transfer_id = $2", [pid, m.transfer_id]);
    else await q("DELETE FROM budget_mods WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
    await logActivity(pid, "budget", null, u.uid, "removed variation", null);
  }
  redirect(`${base(pid)}?tab=mods&saved=1`);
}

export async function addCostEntry(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `${base(pid)}?tab=costs&new=cost`;
  const line = id(fd, "line_id"), amount = await parseMoney(s(fd, "amount")), desc = s(fd, "description"), kind = KINDS.includes(s(fd, "kind") ?? "") ? s(fd, "kind")! : "direct";
  if (!line || amount === null || !desc) fail(back, t("A cost needs a budget line, a description and an amount"));
  const row = await q1<{ code: string }>("SELECT code FROM budget_lines WHERE id = $1 AND project_id = $2", [line, pid]);
  if (!row) fail(back, t("A cost needs a budget line, a description and an amount"));
  await q("INSERT INTO cost_entries (project_id, line_id, kind, description, party, amount, entry_date, created_by) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8)", [pid, line, kind, desc, s(fd, "party"), amount, s(fd, "entry_date"), u.uid]);
  await logActivity(pid, "budget", line, u.uid, "added cost", `${row!.code} ${desc}: ${amount}`);
  redirect(`${base(pid)}?tab=costs&saved=1`);
}

/** Changes a cost already entered (budget line, type, date, who, description, amount). The change is logged with what it was before. */
export async function saveCostEntry(fd: FormData) {
  const pid = id(fd, "project_id")!, cid = id(fd, "id")!;
  const { u } = await projectAction(pid, "edit");
  const { t } = await getT();
  const back = `${base(pid)}?tab=costs&editcost=${cid}`;
  const line = id(fd, "line_id"), amount = await parseMoney(s(fd, "amount")), desc = s(fd, "description"), kind = KINDS.includes(s(fd, "kind") ?? "") ? s(fd, "kind")! : "direct";
  if (!line || amount === null || !desc) fail(back, t("A cost needs a budget line, a description and an amount"));
  const row = await q1<{ code: string }>("SELECT code FROM budget_lines WHERE id = $1 AND project_id = $2", [line, pid]);
  const old = await q1<{ description: string; amount: number; code: string }>("SELECT e.description, e.amount, b.code FROM cost_entries e JOIN budget_lines b ON b.id = e.line_id WHERE e.id = $1 AND e.project_id = $2", [cid, pid]);
  if (!row || !old) fail(back, t("A cost needs a budget line, a description and an amount"));
  await q("UPDATE cost_entries SET line_id=$3, kind=$4, description=$5, party=$6, amount=$7, entry_date=COALESCE($8::date, entry_date) WHERE id=$1 AND project_id=$2", [cid, pid, line, kind, desc, s(fd, "party"), amount, s(fd, "entry_date")]);
  await logActivity(pid, "budget", line, u.uid, "edited cost", `${row!.code} ${desc}: ${amount} (was ${old!.code} ${old!.description}: ${Number(old!.amount)})`);
  redirect(`${base(pid)}?tab=costs&saved=1`);
}

export async function deleteCostEntry(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  const e = await q1<{ description: string }>("SELECT description FROM cost_entries WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
  if (e) {
    await q("DELETE FROM cost_entries WHERE id = $1 AND project_id = $2", [id(fd, "id"), pid]);
    await logActivity(pid, "budget", null, u.uid, "removed cost", e.description);
  }
  redirect(`${base(pid)}?tab=costs&saved=1`);
}

// ---------- import of the original budget from a spreadsheet ----------
export type BudgetReadState = { error?: string; filename?: string; inbox?: number; rows?: { code: string; description: string; amount: number; exists: boolean }[] } | undefined;

type BreakupItem = { code: string; description: string; unit: string; qty: number | null; rate: number | null; amount: number; group: boolean; level: number };

/**
 * The Estimator's Excel file has a second sheet, "Breakup" (Cost code, Item, Description, Unit, Quantity, Rate, Amount):
 * the estimate lines behind each budget line. A sub-item is indented in the Description; a line followed by sub-items is a heading.
 */
function readBreakup(tables: (string | number | null)[][][]): Map<string, BreakupItem[]> {
  const out = new Map<string, BreakupItem[]>();
  for (const tbl of tables) {
    const col: Record<string, number> = {};
    let hdr = -1;
    for (let i = 0; i < Math.min(tbl.length, 10) && hdr < 0; i++) {
      const found: Record<string, number> = {};
      (tbl[i] ?? []).forEach((cell, j) => {
        const h = norm(cell);
        if (["cost code", "budget code", "code"].includes(h) && !("code" in found)) found.code = j;
        else if (["item", "artigo"].includes(h)) found.item = j;
        else if (["description", "descricao"].includes(h)) found.description = j;
        else if (["unit", "unidade"].includes(h)) found.unit = j;
        else if (["quantity", "qty", "quantidade"].includes(h)) found.qty = j;
        else if (["rate", "preco unitario"].includes(h)) found.rate = j;
        else if (["amount", "valor"].includes(h)) found.amount = j;
      });
      if ("code" in found && "item" in found && "qty" in found && "amount" in found) { hdr = i; Object.assign(col, found); }
    }
    if (hdr < 0) continue;
    for (const r of tbl.slice(hdr + 1)) {
      if (!r) continue;
      const code = String(r[col.code] ?? "").trim().slice(0, 40);
      const amount = typeof r[col.amount] === "number" ? Number(r[col.amount]) : null;
      if (!code || amount === null) continue;
      const raw = String(r[col.description] ?? "");
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
      const list = out.get(code.toLowerCase()) ?? [];
      list.push({ code: String(r[col.item] ?? "").trim().slice(0, 40), description: raw.trim().slice(0, 300), unit: String(r[col.unit] ?? "").trim().slice(0, 20), qty: num(r[col.qty]), rate: num(r[col.rate]), amount: Math.round(amount * 100) / 100, group: false, level: /^\s/.test(raw) ? 1 : 0 });
      out.set(code.toLowerCase(), list);
    }
    for (const list of out.values()) list.forEach((it, i) => { if (it.level === 0 && list[i + 1]?.level === 1) it.group = true; });
    break;
  }
  return out;
}

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const HEAD: Record<string, string[]> = {
  code: ["code", "cost code", "budget code", "item", "ref", "codigo", "codigo de custo", "artigo", "capitulo", "n", "id"],
  description: ["description", "name", "trade", "section", "designacao", "descricao", "nome", "especialidade", "capitulos"],
  amount: ["amount", "original budget", "budget", "cost", "total", "total target budget", "target budget", "valor", "orcamento", "orcamento original", "custo", "preco"],
};

/** "€ 38 000,00", "38.000,00", "38,000.50", 38000 → a number (or null). */
export async function parseMoney(v: unknown): Promise<number | null> {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let x = String(v ?? "").replace(/[^\d,.\-]/g, "");
  if (!x || !/\d/.test(x)) return null;
  const c = x.lastIndexOf(","), d = x.lastIndexOf(".");
  if (c >= 0 && d >= 0) x = c > d ? x.replace(/\./g, "").replace(",", ".") : x.replace(/,/g, "");
  else if (c >= 0) x = /,\d{1,2}$/.test(x) && x.split(",").length === 2 ? x.replace(",", ".") : x.replace(/,/g, "");
  else if (d >= 0) x = /\.\d{1,2}$/.test(x) && x.split(".").length === 2 ? x : x.replace(/\./g, "");
  const out = Number(x);
  return Number.isFinite(out) ? out : null;
}

export async function readBudgetFile(_prev: BudgetReadState, fd: FormData): Promise<BudgetReadState> {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  const { t } = await getT();
  const f = fd.get("file");
  if (typeof f !== "object" || f === null || !("arrayBuffer" in f) || f.size === 0) return { error: t("Choose a file first") };
  try {
    // the first sheet (a workbook can have a cover and several sheets) with a heading row that has an amount column and a code or description
    let table: (string | number | null)[][] = [], hdr = -1, col: Record<string, number> = {};
    const tables = readTables((f as File).name, Buffer.from(await (f as File).arrayBuffer()));
    for (const tbl of tables) {
      for (let i = 0; i < Math.min(tbl.length, 30) && hdr < 0; i++) {
        const found: Record<string, number> = {};
        (tbl[i] ?? []).forEach((cell, j) => {
          const h = norm(cell);
          if (!h) return;
          let hit = false;
          for (const [k, list] of Object.entries(HEAD)) if (!(k in found) && list.includes(h)) { found[k] = j; hit = true; }
          // "TOTAL (TARGET BUDGET)", "Valor sem IVA", ...: any other heading that talks about money is the amount
          if (!hit && !("amount" in found) && /(total|budget|valor|amount|orcamento|custo|cost)/.test(h)) found.amount = j;
        });
        if ("amount" in found && ("code" in found || "description" in found)) { hdr = i; col = found; table = tbl; }
      }
      if (hdr >= 0) break;
    }
    if (hdr < 0) return { error: t("Could not find the columns. The first rows need headings such as Code, Description and Amount (or Código, Descrição and Valor).") };
    const have = new Set((await q<{ code: string }>("SELECT lower(code) AS code FROM budget_lines WHERE project_id = $1", [pid])).map((r) => r.code));
    const rows: NonNullable<BudgetReadState>["rows"] = [];
    for (const r of table.slice(hdr + 1)) {
      if (!r) continue;
      const amount = await parseMoney(r[col.amount]);
      const description = String(r[col.description] ?? "").trim(), code = String(r[col.code] ?? "").trim() || description.slice(0, 20);
      if (amount === null || (!description && !code)) continue;
      rows.push({ code: code.slice(0, 40), description: (description || code).slice(0, 200), amount: Math.round(amount * 100) / 100, exists: have.has(code.toLowerCase()) });
    }
    if (rows.length === 0) return { error: t("No budget lines were found in the file.") };
    const kept = rows.slice(0, 1500);
    // a breakup sheet in the same workbook: kept on the server (not sent through the page) until the import
    const breakup = readBreakup(tables);
    let inbox: number | undefined;
    if (kept.some((r) => breakup.has(r.code.toLowerCase()))) {
      const withItems = kept.map((r) => ({ code: r.code, description: r.description, amount: r.amount, items: breakup.get(r.code.toLowerCase()) ?? [] }));
      inbox = (await q1<{ id: number }>("INSERT INTO budget_inbox (source, job_name, rows, handled_at) VALUES ('file', $1, $2::jsonb, now()) RETURNING id", [(f as File).name.slice(0, 200), JSON.stringify(withItems)]))?.id;
    }
    return { filename: (f as File).name, rows: kept, inbox };
  } catch (e) {
    const code = e instanceof ProgrammeError ? e.message : "unreadable";
    return { error: code === "type" ? t("This file type is not supported. Save it as Excel (.xlsx) or CSV.") : code === "size" ? t("The file is too big (12 MB at most).") : t("The file could not be read.") };
  }
}

/** A budget sent by the Estimator that nobody wants (sent twice, wrong job): take it off the waiting list. */
export async function discardBudgetInbox(fd: FormData) {
  const pid = id(fd, "project_id")!;
  await projectAction(pid, "admin");
  if (id(fd, "inbox")) await q("DELETE FROM budget_inbox WHERE id = $1 AND handled_at IS NULL", [id(fd, "inbox")]);
  redirect(`${base(pid)}/import`);
}

/** Step 2: lines with a code that exists get the new original amount; the others are added. */
export async function importBudget(fd: FormData) {
  const pid = id(fd, "project_id")!;
  const { u } = await projectAction(pid, "admin");
  let rows: { code: string; description: string; amount: number }[] = [];
  try { rows = JSON.parse(String(fd.get("rows") ?? "[]")); } catch { rows = []; }
  const chosen = new Set(fd.getAll("pick").map(Number));
  let added = 0, updated = 0;
  // a budget sent by the Offsider Estimator brings its breakup; it is read from the inbox here, not from the form
  type Item = { code: string; description: string; unit: string; qty: number | null; rate: number | null; amount: number; group: boolean; level: number };
  const breakup = new Map<string, Item[]>();
  if (id(fd, "inbox")) {
    const box = await q1<{ rows: { code: string; items?: Item[] }[] }>("SELECT rows FROM budget_inbox WHERE id = $1", [id(fd, "inbox")]);
    for (const r of box?.rows ?? []) if (r.items?.length) breakup.set(String(r.code ?? "").trim().toLowerCase(), r.items);
  }
  await tx(async (c) => {
    let sort = (await c.query<{ n: number }>("SELECT COALESCE(MAX(sort_order),0) AS n FROM budget_lines WHERE project_id = $1", [pid])).rows[0].n;
    for (let i = 0; i < Math.min(rows.length, 1500); i++) {
      if (!chosen.has(i)) continue;
      const r = rows[i], code = String(r.code ?? "").trim().slice(0, 40), amount = Number(r.amount);
      if (!code || !Number.isFinite(amount)) continue;
      const hit = await c.query<{ id: number }>("UPDATE budget_lines SET original_amount = $3, description = $4, source = 'import' WHERE project_id = $1 AND lower(code) = lower($2) RETURNING id", [pid, code, amount, String(r.description ?? "").trim().slice(0, 200) || code]);
      let lineId: number;
      if (hit.rows.length) { updated++; lineId = hit.rows[0].id; }
      else {
        sort += 10;
        lineId = (await c.query<{ id: number }>("INSERT INTO budget_lines (project_id, code, description, original_amount, source, sort_order) VALUES ($1,$2,$3,$4,'import',$5) RETURNING id", [pid, code, String(r.description ?? "").trim().slice(0, 200) || code, amount, sort])).rows[0].id;
        added++;
      }
      const items = breakup.get(code.toLowerCase());
      if (items) {
        // the new estimate replaces the breakup the line had
        await c.query("DELETE FROM budget_items WHERE line_id = $1", [lineId]);
        for (let k = 0; k < items.length; k++) {
          const it = items[k];
          await c.query("INSERT INTO budget_items (line_id, sort_order, code, description, unit, qty, rate, amount, is_group, level) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            [lineId, k, it.code ?? "", it.description ?? "", it.unit ?? "", it.qty, it.rate, Number(it.amount) || 0, it.group === true, it.level === 1 ? 1 : 0]);
        }
      }
    }
  });
  if (id(fd, "inbox")) await q("UPDATE budget_inbox SET handled_at = now() WHERE id = $1", [id(fd, "inbox")]);
  await logActivity(pid, "budget", null, u.uid, "imported budget", `${added} + ${updated}${s(fd, "filename") ? ` · ${s(fd, "filename")}` : ""}`);
  redirect(`${base(pid)}?imported=${added}-${updated}`);
}
