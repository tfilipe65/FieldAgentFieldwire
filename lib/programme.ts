import "server-only";
import { inflateRawSync } from "zlib";

// Reads a construction programme (Gantt) from a file: Excel (.xlsx), CSV, or MS Project XML.
// Everything is read here without extra libraries.

export type ProgRow = {
  name: string;
  start: string | null;   // yyyy-mm-dd
  end: string | null;
  milestone: boolean;
  percent: number | null; // 0..100
  group: string | null;   // the phase (summary row) it sits under
  summary: boolean;       // a phase: it has sub-tasks
  level: number;          // 1 = top level
  resource: string | null; // who does it
};
export type Parsed = { rows: ProgRow[]; warnings: string[]; format: "xlsx" | "csv" | "msproject" };
export class ProgrammeError extends Error { detail?: string; }

const MAX_BYTES = 12 * 1024 * 1024;

// ---------- dates ----------
const p2 = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${y}-${p2(m)}-${p2(d)}` : null;
};
const MONTHS: Record<string, number> = {
  jan: 1, janeiro: 1, january: 1, feb: 2, fev: 2, fevereiro: 2, february: 2, mar: 3, marco: 3, "março": 3, march: 3, apr: 4, abr: 4, abril: 4, april: 4,
  may: 5, mai: 5, maio: 5, jun: 6, junho: 6, june: 6, jul: 7, julho: 7, july: 7, aug: 8, ago: 8, agosto: 8, august: 8, sep: 9, set: 9, setembro: 9, september: 9,
  oct: 10, out: 10, outubro: 10, october: 10, nov: 11, novembro: 11, november: 11, dec: 12, dez: 12, dezembro: 12, december: 12,
};
const year4 = (y: number) => (y < 100 ? 2000 + y : y);

export function parseDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000); return isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    return null;
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return isoOf(+m[1], +m[2], +m[3]);
  m = /(?<![\d.])(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?![\d.])/.exec(s) ?? /(?<![\d.])(\d{1,2})[.\-](\d{1,2})[.\-](\d{4})(?![\d.])/.exec(s);   // day first, as in Portugal
  if (m) return isoOf(year4(+m[3]), +m[2], +m[1]);
  m = /(\d{1,2})\s*(?:de\s+)?([A-Za-zçÇ]{3,10})\.?\s*(?:de\s+)?(\d{2,4})/.exec(s); // 3 Dec 2026, 3 de dezembro de 2026
  if (m) { const mo = MONTHS[m[2].toLowerCase()]; if (mo) return isoOf(year4(+m[3]), mo, +m[1]); }
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Number(s));
  return null;
}
/** Adds working days (Monday to Friday); duration 1 day = same day. */
function addWorkdays(startIso: string, days: number): string {
  const d = new Date(startIso + "T00:00:00Z");
  let left = Math.max(0, Math.round(days) - 1);
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return d.toISOString().slice(0, 10);
}

// ---------- zip / xlsx ----------
function entries(buf: Buffer) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ProgrammeError("not a zip");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, () => Buffer>();
  for (let n = 0; n < count && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    out.set(name, () => {
      const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : inflateRawSync(data, { maxOutputLength: 80 * 1024 * 1024 });
    });
  }
  return out;
}
const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(+c)).replace(/&amp;/g, "&");
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, "").toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

type Cell = string | number | null;
/** Every visible sheet of the workbook, in order (a workbook often has a cover, a model and hidden working sheets). */
function readXlsxSheets(buf: Buffer): Cell[][][] {
  const z = entries(buf);
  const text = (name: string) => z.get(name)?.().toString("utf8");
  const shared: string[] = [];
  const sst = text("xl/sharedStrings.xml");
  if (sst) for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(unxml([...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")));
  const wb = text("xl/workbook.xml") ?? "", rels = text("xl/_rels/workbook.xml.rels") ?? "";
  const targets: string[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    if (/state="(hidden|veryHidden)"/.test(m[0])) continue;
    const rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
    const rel = rid && new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*>`).exec(rels)?.[0];
    const tg = rel && /Target="([^"]+)"/.exec(rel)?.[1];
    if (tg) targets.push(tg.startsWith("/") ? tg.slice(1) : "xl/" + tg.replace(/^\.\//, ""));
  }
  if (!targets.length) targets.push(...[...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort());
  const out: Cell[][][] = [];
  for (const target of targets.slice(0, 10)) {
    const sheet = text(target);
    if (!sheet) continue;
    const rows: Cell[][] = [];
    for (const row of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r: Cell[] = [];
      for (const c of (row[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1], type = /\bt="(\w+)"/.exec(c[1])?.[1];
        if (!ref) continue;
        const body = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val: Cell = null;
        if (type === "s" && v !== undefined) val = shared[+v] ?? null;
        else if (type === "inlineStr") val = unxml([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
        else if (type === "str" || type === "e") val = v === undefined ? null : unxml(v);
        else if (v !== undefined) val = Number.isFinite(Number(v)) ? Number(v) : unxml(v);
        r[colIndex(ref)] = val;
      }
      rows.push(r);
    }
    out.push(rows);
  }
  if (!out.length) throw new ProgrammeError("no sheet");
  return out;
}

// ---------- csv ----------
function readCsv(buf: Buffer): Cell[][] {
  let text = buf.toString("utf8");
  if (text.includes("�")) text = buf.toString("latin1");   // Excel in Portugal saves CSV as Windows-1252
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", "\t", ","].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Cell[][] = [];
  let row: Cell[] = [], cur = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; rows.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

// ---------- table to rows ----------
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
const ALIASES: Record<string, string[]> = {
  name: ["task name", "task", "name", "activity", "activity name", "description", "main budget heading", "budget heading", "work package", "tarefa", "nome da tarefa", "nome", "atividade", "designacao", "descricao"],
  start: ["start", "start date", "begin", "inicio", "data inicio", "data de inicio", "comeco"],
  end: ["finish", "end", "end date", "finish date", "due", "due date", "fim", "data fim", "data de fim", "termino", "data de termino", "conclusao", "data limite", "prazo"],
  duration: ["duration", "dur", "days", "duracao", "dias"],
  percent: ["% complete", "percent complete", "progress", "% concluido", "% completo", "% concluida", "progresso", "percentagem", "% progresso"],
  milestone: ["milestone", "marco"],
  level: ["outline level", "level", "nivel da estrutura de topicos", "nivel"],
  wbs: ["wbs", "edt"],
  group: ["phase", "group", "fase", "grupo", "category", "categoria"],
  status: ["status", "estado", "situacao"],
  resource: ["resource", "resource names", "resource name", "recurso", "recursos", "responsavel", "subempreiteiro", "empresa"],
};
const truthy = (v: Cell) => v != null && /^(1|true|yes|y|x|sim|s|verdadeiro)$/i.test(String(v).trim());

function tableToRows(table: Cell[][]): { rows: ProgRow[]; warnings: string[] } {
  const warnings: string[] = [];
  let hdr = -1, col: Record<string, number> = {};
  for (let i = 0; i < Math.min(table.length, 25) && hdr < 0; i++) {
    const found: Record<string, number> = {};
    (table[i] ?? []).forEach((cell, j) => {
      const h = norm(cell);
      if (!h) return;
      for (const [k, list] of Object.entries(ALIASES)) if (!(k in found) && list.includes(h)) found[k] = j;
    });
    if ("name" in found && ("start" in found || "end" in found)) { hdr = i; col = found; }
  }
  if (hdr < 0) throw new ProgrammeError("no-columns");
  const raw: { name: string; level: number; start: string | null; end: string | null; dur: number | null; milestone: boolean; percent: number | null; group: string | null; resource: string | null }[] = [];
  let badDates = 0;
  for (const r of table.slice(hdr + 1)) {
    if (!r) continue;
    const cellName = r[col.name];
    const name = String(cellName ?? "").trim();
    if (!name) continue;
    let start = col.start !== undefined ? parseDate(r[col.start]) : null, end = col.end !== undefined ? parseDate(r[col.end]) : null;
    if (col.start !== undefined && r[col.start] != null && r[col.start] !== "" && !start) badDates++;
    if (col.end !== undefined && r[col.end] != null && r[col.end] !== "" && !end) badDates++;
    if (!start && !end && name.length > 70) continue;
    const dm = col.duration !== undefined ? /(\d+(?:[.,]\d+)?)/.exec(String(r[col.duration] ?? "")) : null;
    const dur = dm ? Number(dm[1].replace(",", ".")) : null;
    if (!end && start && dur != null && dur > 0) end = addWorkdays(start, dur);
    if (!start && end) start = end;
    const stText = col.status !== undefined ? norm(r[col.status]) : "";
    const pcText = col.percent !== undefined ? String(r[col.percent] ?? "").replace("%", "").replace(",", ".").trim() : "";
    const pc = pcText === "" ? NaN : Number(pcText);
    let level = 1;
    if (col.level !== undefined && Number.isFinite(Number(r[col.level]))) level = Math.max(1, Number(r[col.level]));
    else if (col.wbs !== undefined && r[col.wbs] != null) level = String(r[col.wbs]).split(".").filter(Boolean).length || 1;
    else level = 1 + Math.floor((/^\s*/.exec(String(cellName))?.[0].length ?? 0) / 2);
    raw.push({
      name, level, start, end, dur,
      milestone: (col.milestone !== undefined && truthy(r[col.milestone])) || dur === 0 || (!!start && start === end && /milestone|marco/i.test(name)),
      percent: Number.isFinite(pc) ? pc : /^(completed|complete|done|concluid|concluido|feito|terminad)/.test(stText) ? 100 : null,
      group: col.group !== undefined && r[col.group] != null && String(r[col.group]).trim() ? String(r[col.group]).trim() : null,
      resource: col.resource !== undefined && r[col.resource] != null && String(r[col.resource]).trim() ? String(r[col.resource]).trim().slice(0, 120) : null,
    });
  }
  if (badDates) warnings.push(`${badDates} dates could not be read and were left empty`);
  // percentages written as fractions (0.4) become 40
  const pcs = raw.map((x) => x.percent).filter((x): x is number => x != null);
  if (pcs.length && Math.max(...pcs) <= 1) raw.forEach((x) => { if (x.percent != null) x.percent = Math.round(x.percent * 100); });
  // phases: rows followed by deeper rows
  const rows: ProgRow[] = [];
  const parents: string[] = [];
  raw.forEach((x, i) => {
    const summary = raw[i + 1] !== undefined && raw[i + 1].level > x.level;
    parents.length = Math.max(0, x.level - 1);
    const group = x.group ?? (parents.length ? parents[parents.length - 1] : null);
    if (summary) parents[x.level - 1] = x.name;
    rows.push({ name: x.name, start: x.start, end: x.end ?? x.start, milestone: x.milestone && !summary, percent: x.percent, group: summary ? null : group, summary, level: x.level, resource: x.resource });
  });
  return { rows, warnings };
}

// ---------- MS Project XML ----------
function readMsProject(buf: Buffer): { rows: ProgRow[]; warnings: string[] } {
  const xml = buf.toString("utf8");
  const raw: { name: string; level: number; start: string | null; end: string | null; milestone: boolean; percent: number | null }[] = [];
  const get = (b: string, tag: string) => { const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(b); return m ? unxml(m[1]).trim() : null; };
  for (const m of xml.matchAll(/<Task>([\s\S]*?)<\/Task>/g)) {
    const b = m[1];
    const name = get(b, "Name"), level = Number(get(b, "OutlineLevel") ?? 1);
    if (!name || level === 0 || get(b, "IsNull") === "1") continue;
    raw.push({ name, level, start: parseDate(get(b, "Start")), end: parseDate(get(b, "Finish")), milestone: get(b, "Milestone") === "1", percent: get(b, "PercentComplete") ? Number(get(b, "PercentComplete")) : null });
  }
  const rows: ProgRow[] = [];
  const parents: string[] = [];
  raw.forEach((x, i) => {
    const summary = raw[i + 1] !== undefined && raw[i + 1].level > x.level;
    parents.length = Math.max(0, x.level - 1);
    const group = parents.length ? parents[parents.length - 1] : null;
    if (summary) parents[x.level - 1] = x.name;
    rows.push({ name: x.name, start: x.start, end: x.end, milestone: x.milestone && !summary, percent: x.percent, group: summary ? null : group, summary, level: x.level, resource: null });
  });
  return { rows, warnings: [] };
}

const DONE = /^(completed|complete|done|concluid|concluido|feito|terminad)/;
/** Rows without a % complete take it from a Status column on any sheet of the workbook that lists the same task names. */
function applyStatuses(rows: ProgRow[], sheets: Cell[][][]) {
  const done = new Set<string>();
  for (const tbl of sheets) {
    let nameCol = -1, stCol = -1, hdr = -1;
    for (let i = 0; i < Math.min(tbl.length, 25) && hdr < 0; i++) {
      nameCol = -1; stCol = -1;
      (tbl[i] ?? []).forEach((c, j) => { const h = norm(c); if (nameCol < 0 && ALIASES.name.includes(h)) nameCol = j; if (stCol < 0 && ALIASES.status.includes(h)) stCol = j; });
      if (nameCol >= 0 && stCol >= 0) hdr = i;
    }
    if (hdr < 0) continue;
    for (const r of tbl.slice(hdr + 1)) if (r && DONE.test(norm(r[stCol])) && norm(r[nameCol])) done.add(norm(r[nameCol]));
  }
  for (const r of rows) if (r.percent == null && done.has(norm(r.name))) r.percent = 100;
}

/** The first sheet whose rows have the columns we need; the others (covers, notes, working sheets) are skipped. */
function firstSheetWithColumns(sheets: Cell[][][]): { rows: ProgRow[]; warnings: string[] } {
  for (const tbl of sheets) {
    try { const r = tableToRows(tbl); if (r.rows.length) { applyStatuses(r.rows, sheets); return r; } } catch { /* try the next sheet */ }
  }
  // no sheet has headings we know: work the columns out from what is in them (a name column and two columns of dates)
  for (const tbl of sheets) {
    const rows = guessRows(tbl);
    if (rows) { applyStatuses(rows, sheets); return { rows, warnings: ["guessed"] }; }
  }
  const seen = sheets.map(headingsSeen).join(" ");
  const err = new ProgrammeError(/(quantity|quantidade|\brate\b|preco unit|unit price)/i.test(seen) && !/(start|inicio|finish|fim)/i.test(seen) ? "estimate" : "no-columns");
  err.detail = sheets.map((tbl, i) => `#${i + 1}: ` + (headingsSeen(tbl) || "(empty)")).join("  ·  ").slice(0, 400);
  throw err;
}

/** For the error message: the row that looks most like headings, so a person can see what the file holds. */
function headingsSeen(tbl: Cell[][]): string {
  let best: string[] = [];
  for (const r of tbl.slice(0, 30)) {
    const texts = (r ?? []).filter((c): c is string => typeof c === "string" && c.trim() !== "").map((c) => c.trim().slice(0, 24));
    if (texts.length > best.length) best = texts;
  }
  return best.slice(0, 8).join(" | ");
}

/** A table whose headings are not recognised: the name column is the one with the most text, the dates are the two columns with the most dates. */
function guessRows(tbl: Cell[][]): ProgRow[] | null {
  const width = Math.max(0, ...tbl.map((r) => r?.length ?? 0));
  const isDate = (v: Cell) => { if (v == null || v === "") return false; const d = parseDate(v); return d !== null && d >= "2000-01-01" && d <= "2100-12-31" && (typeof v !== "number" || (v > 36526 && v < 73415)); };
  const dateCols: [number, number][] = [];
  for (let c = 0; c < width; c++) {
    let n = 0;
    for (const r of tbl) if (r && isDate(r[c] ?? null)) n++;
    if (n >= 3) dateCols.push([c, n]);
  }
  if (dateCols.length < 2) return null;
  const [startCol, endCol] = dateCols.sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]).sort((a, b) => a - b);
  let nameCol = -1, best = 0;
  for (let c = 0; c < width; c++) {
    if (c === startCol || c === endCol) continue;
    let n = 0;
    for (const r of tbl) { const v = r?.[c]; if (typeof v === "string" && v.trim().length > 2 && !isDate(v)) n++; }
    if (n > best) { best = n; nameCol = c; }
  }
  if (nameCol < 0 || best < 3) return null;
  const rows: ProgRow[] = [];
  for (const r of tbl) {
    if (!r) continue;
    const name = typeof r[nameCol] === "string" ? String(r[nameCol]).trim() : "";
    const start = parseDate(r[startCol] ?? null), end = parseDate(r[endCol] ?? null);
    if (!name || (!start && !end) || (!start && !end && name.length > 70)) continue;
    rows.push({ name: name.slice(0, 200), start: start ?? end, end: end ?? start, milestone: false, percent: null, group: null, summary: false, level: 1, resource: null });
  }
  // a real programme has dates on nearly every line, and a finish that is not before its start
  let texts = 0;
  for (const r of tbl) if (typeof r?.[nameCol] === "string" && String(r[nameCol]).trim().length > 2) texts++;
  const ordered = rows.filter((r) => r.start! <= r.end!).length;
  return rows.length >= 3 && rows.length >= texts * 0.7 && ordered >= rows.length * 0.9 ? rows : null;
}

// ---------- entry point ----------
/** Throws ProgrammeError with code "type" | "size" | "empty" | "no-columns" | "unreadable". */
export function parseProgramme(filename: string, buf: Buffer): Parsed {
  if (buf.length > MAX_BYTES) throw new ProgrammeError("size");
  const ext = (/\.([a-z0-9]+)$/i.exec(filename)?.[1] ?? "").toLowerCase();
  let out: { rows: ProgRow[]; warnings: string[] }, format: Parsed["format"];
  try {
    if (ext === "xlsx" || ext === "xlsm") { format = "xlsx"; out = firstSheetWithColumns(readXlsxSheets(buf)); }
    else if (ext === "csv" || ext === "txt") { format = "csv"; out = firstSheetWithColumns([readCsv(buf)]); }
    else if (ext === "xml") { format = "msproject"; out = readMsProject(buf); }
    else throw new ProgrammeError("type");
  } catch (e) {
    if (e instanceof ProgrammeError) throw e;
    throw new ProgrammeError("unreadable");
  }
  if (out.rows.length === 0) throw new ProgrammeError("empty");
  return { ...out, rows: out.rows.slice(0, 2000), format };
}

/** Every sheet of an Excel file (or the one table of a CSV), for other imports such as the budget. */
export function readTables(filename: string, buf: Buffer): (string | number | null)[][][] {
  if (buf.length > MAX_BYTES) throw new ProgrammeError("size");
  const ext = (/\.([a-z0-9]+)$/i.exec(filename)?.[1] ?? "").toLowerCase();
  try {
    if (ext === "xlsx" || ext === "xlsm") return readXlsxSheets(buf);
    if (ext === "csv" || ext === "txt") return [readCsv(buf)];
  } catch {
    throw new ProgrammeError("unreadable");
  }
  throw new ProgrammeError("type");
}
