import { strFromU8, unzipSync } from 'fflate';
import { DOMParser } from 'linkedom'; // the server has no browser DOM
import { closePath, concatTransformationMatrix, endPath, fill, fillAndStroke, appendBezierCurve, lineTo, moveTo, PDFDocument, popGraphicsState, pushGraphicsState, rgb, setFillingRgbColor, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, StandardFonts, stroke, LineCapStyle, LineJoinStyle, clip, clipEvenOdd, PDFOperator, PDFOperatorNames, type PDFFont, type PDFPage } from 'pdf-lib';
import { MM_PER_PDF_UNIT } from './scale';
const fillEvenOdd = () => PDFOperator.of(PDFOperatorNames.FillEvenOdd);
const fillAndStrokeEvenOdd = () => PDFOperator.of(PDFOperatorNames.FillEvenOddAndStroke);

/**
 * DWFX drawings (Autodesk Design Review's format) in the takeoff (Tony, 21/11/2026). A DWFX is a zip of XPS pages,
 * one per plotted sheet (layout), at its true paper size, with its lines, fills and text as vectors. Each sheet
 * becomes a page of one PDF at that paper size, so it is measured like any PDF; its scale comes from the sheet's
 * plot data (paper mm per drawing unit), when that gives a usual drawing scale.
 */

export interface DwfxSheet {
  name: string;
  /** Page size in PDF points. */
  widthPt: number;
  heightPt: number;
  paperMm: { w: number; h: number } | null;
  /** 1:ratio found in the sheet's plot data, or null when it isn't there or isn't a usual scale. */
  ratio: number | null;
}

type Files = Record<string, Uint8Array>;
type M = [number, number, number, number, number, number];

const norm = (p: string) => p.replace(/^\//, '').split('?')[0]!;
const text = (files: Files, path: string) => {
  const f = files[norm(path)];
  return f ? strFromU8(f) : null;
};
const dirOf = (p: string) => norm(p).replace(/[^/]*$/, '');

/** The pages in plotted order, with each page's descriptor and plot-data files. */
function pagesOf(files: Files) {
  const seq = Object.keys(files).find((k) => /\.fdseq$/i.test(k));
  const docs = seq ? [...strFromU8(files[seq]!).matchAll(/Source="([^"]+)"/g)].map((m) => m[1]!) : Object.keys(files).filter((k) => /\.fdoc$/i.test(k));
  const pages: string[] = [];
  for (const d of docs) {
    const fdoc = text(files, d);
    if (!fdoc) continue;
    for (const m of fdoc.matchAll(/<PageContent[^>]*Source="([^"]+)"/g)) pages.push(norm(m[1]!.startsWith('/') ? m[1]! : dirOf(d) + m[1]!));
  }
  return pages;
}

const STD_RATIOS = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000];

/**
 * The scale of a sheet from its plot data: W2X <Units Transform> = plot units per drawing unit, and the descriptor's
 * graphics transform = paper mm per plot unit. Drawings in metres give 1:(1000 ÷ paper mm per unit), e.g. 10 mm → 1:100;
 * centimetres and millimetres are tried after, and only a usual scale (within 1 %) is taken.
 */
export function ratioFromPlot(unitsPerDrawingUnit: number, mmPerPlotUnit: number, unitsLabel = ''): number | null {
  const paperMmPerUnit = unitsPerDrawingUnit * mmPerPlotUnit;
  if (!(paperMmPerUnit > 0)) return null;
  // "Millimeters" at exactly 1 paper mm per unit = the paper's own units: the file holds no drawing scale.
  // Was read as metres = 1:1000 (Tony's 2017 VDL plans, really 1:100, 26/11/2026).
  if (/millimet/i.test(unitsLabel) && Math.abs(paperMmPerUnit - 1) < 1e-6) return null;
  for (const unitMm of [1000, 10, 1]) {
    const r = unitMm / paperMmPerUnit;
    const std = STD_RATIOS.find((s) => Math.abs(s - r) / s < 0.01);
    if (std && (unitMm !== 1000 || std >= 10)) return std;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' };
/**
 * An XML attribute's text with its entities decoded. Design Review escapes some names twice
 * ("CORTES AA&amp;apos;"), so it runs until nothing changes (at most 3 times).
 */
export function xmlText(s: string): string {
  for (let k = 0; k < 3; k++) {
    const next = s.replace(/&(#x[0-9a-f]+|#\d+|amp|apos|quot|lt|gt);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    );
    if (next === s) break;
    s = next;
  }
  return s;
}

function sheetInfo(files: Files, page: string, i: number): Omit<DwfxSheet, 'widthPt' | 'heightPt'> {
  const dir = dirOf(page);
  const desc = text(files, dir + 'descriptor.xml') ?? '';
  const name = xmlText(desc.match(/<ePlot:Page[^>]*\sname="([^"]*)"/)?.[1] ?? `Sheet ${i + 1}`);
  const paper = desc.match(/<ePlot:Paper[^>]*units="mm"[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"/);
  const mmPerPlot = Number(desc.match(/GraphicResource[^>]*transform="([\d.eE+-]+)/)?.[1]);
  // The most common <Units> scale among the sheet's plot-data files.
  const counts = new Map<number, number>();
  const labels = new Map<number, string>();
  for (const k of Object.keys(files)) {
    if (!k.startsWith(dir) || !/\.xml$/i.test(k) || k.endsWith('descriptor.xml')) continue;
    for (const m of strFromU8(files[k]!).matchAll(/<Units[^>]*>/g)) {
      const t = m[0].match(/Transform="([\d.eE+-]+)/)?.[1];
      if (!t) continue;
      const u = Math.round(Number(t) * 1000) / 1000;
      counts.set(u, (counts.get(u) ?? 0) + 1);
      if (!labels.has(u)) labels.set(u, m[0].match(/Label="([^"]*)"/)?.[1] ?? '');
    }
  }
  const units = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    name,
    paperMm: paper ? { w: Number(paper[1]), h: Number(paper[2]) } : null,
    ratio: units && mmPerPlot > 0 ? ratioFromPlot(units, mmPerPlot, labels.get(units)) : null,
  };
}

// ---------- XPS path data ----------

/** XPS abbreviated geometry → PDF path operators (and the fill rule: F0 even-odd, F1 non-zero). */
export function pathOps(data: string): { ops: PDFOperator[]; evenOdd: boolean } {
  const ops: PDFOperator[] = [];
  const tok = data.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
  let i = 0;
  let evenOdd = true;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: [number, number] | null = null;
  let cmd = '';
  const num = () => Number(tok[i++]);
  const isNum = () => i < tok.length && !/[A-Za-z]/.test(tok[i]!);
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i]!)) cmd = tok[i++]!;
    else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (C) {
      case 'F':
        evenOdd = num() === 0;
        cmd = '';
        break;
      case 'M':
        cx = ox + num();
        cy = oy + num();
        sx = cx;
        sy = cy;
        ops.push(moveTo(cx, cy));
        cmd = rel ? 'l' : 'L'; // further pairs are lines
        lastCtrl = null;
        break;
      case 'L':
        cx = ox + num();
        cy = oy + num();
        ops.push(lineTo(cx, cy));
        lastCtrl = null;
        break;
      case 'H':
        cx = (rel ? cx : 0) + num();
        ops.push(lineTo(cx, cy));
        lastCtrl = null;
        break;
      case 'V':
        cy = (rel ? cy : 0) + num();
        ops.push(lineTo(cx, cy));
        lastCtrl = null;
        break;
      case 'C': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        cx = ox + num();
        cy = oy + num();
        ops.push(appendBezierCurve(x1, y1, x2, y2, cx, cy));
        lastCtrl = [x2, y2];
        break;
      }
      case 'S': {
        const x1 = lastCtrl ? 2 * cx - lastCtrl[0] : cx, y1 = lastCtrl ? 2 * cy - lastCtrl[1] : cy;
        const x2 = ox + num(), y2 = oy + num();
        cx = ox + num();
        cy = oy + num();
        ops.push(appendBezierCurve(x1, y1, x2, y2, cx, cy));
        lastCtrl = [x2, y2];
        break;
      }
      case 'Q': {
        const qx = ox + num(), qy = oy + num();
        const x = ox + num(), y = oy + num();
        ops.push(appendBezierCurve(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y));
        cx = x;
        cy = y;
        lastCtrl = null;
        break;
      }
      case 'A': {
        // An elliptical arc, drawn as short lines (as the DXF reader does).
        const rx = Math.abs(num()), ry = Math.abs(num()), rotDeg = num(), large = num() !== 0, sweep = num() !== 0;
        const x = ox + num(), y = oy + num();
        for (const [px, py] of arcPoints(cx, cy, rx, ry, rotDeg, large, sweep, x, y)) ops.push(lineTo(px, py));
        cx = x;
        cy = y;
        lastCtrl = null;
        break;
      }
      case 'Z':
        ops.push(closePath());
        cx = sx;
        cy = sy;
        cmd = '';
        lastCtrl = null;
        break;
      default:
        // Unknown command: skip its numbers.
        while (isNum()) i++;
        cmd = '';
    }
    if (cmd && !isNum() && i < tok.length && !/[A-Za-z]/.test(tok[i]!)) i++;
  }
  return { ops, evenOdd };
}

/** SVG / XPS arc → points along it (endpoint parameterisation, W3C appendix F.6). */
function arcPoints(x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): [number, number][] {
  if (!rx || !ry) return [[x2, y2]];
  const phi = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cxx = cos * cxp - sin * cyp + (x1 + x2) / 2, cyy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(4, Math.ceil((Math.abs(dt) / (Math.PI / 2)) * 8));
  const out: [number, number][] = [];
  for (let k = 1; k <= n; k++) {
    const t = t1 + (dt * k) / n;
    out.push([cxx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cyy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]);
  }
  return out;
}

// ---------- XPS page → PDF page ----------

const matrix = (s: string | null): M | null => {
  if (!s) return null;
  const n = s.split(/[\s,]+/).map(Number);
  return n.length === 6 && n.every(Number.isFinite) ? (n as M) : null;
};
const colour = (s: string | null) => {
  if (!s || !s.startsWith('#')) return null;
  const h = s.slice(1);
  const [a, r, g, b] = h.length === 8 ? [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6), h.slice(6, 8)] : ['ff', h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
  if (parseInt(a!, 16) === 0) return null;
  return rgb(parseInt(r!, 16) / 255, parseInt(g!, 16) / 255, parseInt(b!, 16) / 255);
};
const CAP: Record<string, LineCapStyle> = { Flat: LineCapStyle.Butt, Round: LineCapStyle.Round, Square: LineCapStyle.Projecting, Triangle: LineCapStyle.Round };
const JOIN: Record<string, LineJoinStyle> = { Miter: LineJoinStyle.Miter, Round: LineJoinStyle.Round, Bevel: LineJoinStyle.Bevel };

/**
 * Appends one by one: `out.push(...ops)` overflows the call stack when one path has a few hundred
 * thousand operators (Tony's 2017 VDL plans, sheet 01, 26/11/2026: "Maximum call stack size exceeded").
 */
function pushAll<T>(out: T[], ops: T[]) {
  for (const op of ops) out.push(op);
}

function drawPage(page: PDFPage, root: Element, font: PDFFont, heightPt: number) {
  const out: PDFOperator[] = [];
  // XPS units (1/96 in, y down) → PDF points (y up).
  out.push(pushGraphicsState(), concatTransformationMatrix(0.75, 0, 0, -0.75, 0, heightPt));
  const allowed = new Set(font.getCharacterSet());
  const textOps: { at: number; run: () => void }[] = [];

  const clipWith = (el: Element) => {
    const c = el.getAttribute('Clip');
    if (!c || c.startsWith('{')) return;
    const p = pathOps(c);
    pushAll(out, p.ops);
    out.push(p.evenOdd ? clipEvenOdd() : clip(), endPath());
  };

  const walk = (el: Element) => {
    const tag = el.localName;
    if (tag === 'Canvas' || tag === 'Path' || tag === 'Glyphs') {
      out.push(pushGraphicsState());
      const m = matrix(el.getAttribute('RenderTransform'));
      if (m) out.push(concatTransformationMatrix(...m));
      clipWith(el);
      if (tag === 'Path') {
        const data = el.getAttribute('Data');
        if (data && !data.startsWith('{')) {
          const p = pathOps(data);
          const f = colour(el.getAttribute('Fill'));
          const s = colour(el.getAttribute('Stroke'));
          if (p.ops.length && (f || s)) {
            if (s) {
              out.push(setStrokingRgbColor(s.red, s.green, s.blue), setLineWidth(Number(el.getAttribute('StrokeThickness') ?? 1) || 1));
              out.push(setLineCap(CAP[el.getAttribute('StrokeStartLineCap') ?? 'Flat'] ?? LineCapStyle.Butt), setLineJoin(JOIN[el.getAttribute('StrokeLineJoin') ?? 'Miter'] ?? LineJoinStyle.Miter));
            }
            if (f) out.push(setFillingRgbColor(f.red, f.green, f.blue));
            pushAll(out, p.ops);
            out.push(f && s ? (p.evenOdd ? fillAndStrokeEvenOdd() : fillAndStroke()) : f ? (p.evenOdd ? fillEvenOdd() : fill()) : stroke());
          }
        }
      } else if (tag === 'Glyphs') {
        const str = [...(el.getAttribute('UnicodeString') ?? '').replace(/^\{\}/, '')].filter((ch) => allowed.has(ch.codePointAt(0)!)).join('');
        const size = Number(el.getAttribute('FontRenderingEmSize'));
        const f = colour(el.getAttribute('Fill')) ?? rgb(0, 0, 0);
        if (str.trim() && size > 0) {
          const x = Number(el.getAttribute('OriginX') ?? 0);
          const y = Number(el.getAttribute('OriginY') ?? 0);
          // Text is drawn the right way up: flip back at its origin.
          out.push(concatTransformationMatrix(1, 0, 0, -1, x, y));
          const at = out.length;
          textOps.push({ at, run: () => page.drawText(str, { x: 0, y: 0, size, font, color: f }) });
        }
      }
      for (const c of el.children) walk(c);
      out.push(popGraphicsState());
    } else for (const c of el.children) walk(c);
  };
  for (const c of root.children) walk(c);
  out.push(popGraphicsState());
  // Write in order, with each text drawn (by pdf-lib) where it belongs among the path operators.
  // In chunks: a big sheet has far more operators than one call can take.
  const write = (a: number, b: number) => {
    for (let k = a; k < b; k += 5000) page.pushOperators(...out.slice(k, Math.min(b, k + 5000)));
  };
  let from = 0;
  for (const t of textOps) {
    write(from, t.at);
    t.run();
    from = t.at;
  }
  write(from, out.length);
}

/** The sheets of a DWFX file (names, paper sizes and scales), without drawing them. */
export function listDwfxSheets(bytes: Uint8Array): DwfxSheet[] {
  const files = unzipSync(bytes);
  return pagesOf(files).map((p, i) => {
    const xml = text(files, p) ?? '';
    const w = Number(xml.match(/<FixedPage[^>]*\sWidth="([\d.]+)"/)?.[1] ?? 0);
    const h = Number(xml.match(/<FixedPage[^>]*\sHeight="([\d.]+)"/)?.[1] ?? 0);
    return { ...sheetInfo(files, p, i), widthPt: w * 0.75, heightPt: h * 0.75 };
  });
}

/** The chosen sheets (indexes from listDwfxSheets) as one PDF, a page each at true paper size. Reads the XML with linkedom. */
export async function dwfxToPdf(bytes: Uint8Array, pick?: number[], title?: string): Promise<{ pdf: Uint8Array; sheets: DwfxSheet[] }> {
  const files = unzipSync(bytes);
  const pages = pagesOf(files);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  if (title) doc.setTitle(title);
  const sheets: DwfxSheet[] = [];
  const parser = new DOMParser();
  for (const [i, p] of pages.entries()) {
    if (pick && !pick.includes(i)) continue;
    const xml = text(files, p);
    if (!xml) continue;
    const root = parser.parseFromString(xml, 'text/xml').documentElement as unknown as Element;
    const w = Number(root.getAttribute('Width')) * 0.75;
    const h = Number(root.getAttribute('Height')) * 0.75;
    if (!(w > 0 && h > 0)) continue;
    const page = doc.addPage([w, h]);
    drawPage(page, root, font, h);
    sheets.push({ ...sheetInfo(files, p, i), widthPt: w, heightPt: h });
  }
  return { pdf: await doc.save(), sheets };
}

/** A sheet's scale for the takeoff: the plotted 1:ratio at true paper size (exact, like a DWG printed by Offsider). */
export const dwfxScale = (ratio: number) => ({ method: 'preset' as const, mmPerUnit: ratio * MM_PER_PDF_UNIT, ratio, paper: 'actual' as const });
