import { drawingFrom, guessUnitMm, parseDxf, unitMm, type Box, type CadDrawing, type CadPath, type CadText, type Ent } from './dxf';

/**
 * The paper layouts of a DWG / DXF (Tony, 21/11/2026: "Layouts (paper space): yes"), as TrueView shows them: each
 * layout's own lines (title block, frame, notes) and, in each viewport, the model drawing at the viewport's scale,
 * clipped to the viewport. The layout prints 1:1 on its paper; its scale for measuring is the main viewport's.
 *
 * dxf-parser leaves out VIEWPORT entities and the LAYOUT objects, so those are read from the DXF text here.
 */

export interface Viewport {
  owner: string; // block record handle
  id: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  viewCx: number;
  viewCy: number;
  viewH: number;
  targetX: number;
  targetY: number;
  twist: number;
  on: boolean;
  frozen: string[]; // layer handles
}

export interface LayoutInfo {
  name: string;
  tab: number;
  block: string; // *Paper_Space…
  /** Paper limits in paper units. */
  limits: Box | null;
  /** Paper size (mm) from the plot settings. */
  paperMm: { w: number; h: number } | null;
}

export interface DxfLayout extends LayoutInfo {
  drawing: CadDrawing;
  /** 1:ratio of the largest viewport (null: no viewport with the model in it). */
  ratio: number | null;
  viewports: number;
  /** Paper mm per paper unit: 1 usually; 10 when the sheet is drawn in centimetres (42 units for 420 mm). */
  paperUnitMm: number;
  /** Laid out by someone (frame / title block, or views at a drawing scale), not an untouched default layout. */
  sheet: boolean;
}

/**
 * Paper mm per paper unit, from the paper size (plot settings) against the limits: most practices draw sheets in
 * millimetres, but some in centimetres (Tony's CP_2023_056 AVAC: 42 × 42 units on a 420 × 420 sheet, 26/11/2026).
 */
export function exactPaperUnit(paperMm: { w: number; h: number } | null, limits: Box | null): number | undefined {
  const w = limits ? limits.maxX - limits.minX : 0;
  if (!paperMm || !(w > 0)) return undefined;
  const k = paperMm.w / w;
  return [1, 10, 25.4, 100, 1000].find((u) => Math.abs(k - u) / u < 0.02);
}

export function paperUnitOf(paperMm: { w: number; h: number } | null, limits: Box | null): number {
  if (!limits) return 1;
  const w = limits.maxX - limits.minX;
  if (!(w > 0)) return 1;
  const exact = exactPaperUnit(paperMm, limits);
  if (exact) return exact;
  // A sheet under 10 units across can't be millimetres: drawn in metres (Tony's 1059 VDL "lift", 12/12/2026: an A1
  // 0,935 units wide while its plot settings still said A4). The unit that makes it a real sheet (100–2 500 mm),
  // nearest the plot size when there is one.
  if (w < 10) {
    // A standard sheet side (A4–A0: 210 … 1 189 mm) settles it — MV01 is 2,38 × 0,594: an A1-high strip in metres.
    const h = limits.maxY - limits.minY;
    const iso = [210, 297, 420, 594, 841, 1189];
    const std = [1000, 100, 10].find((u) => [w * u, h * u].some((d) => iso.some((s) => Math.abs(d - s) / s < 0.03)));
    if (std) return std;
    const fit = [1000, 100, 10].filter((u) => w * u >= 100 && w * u <= 2500);
    const want = paperMm?.w ?? 841;
    if (fit.length) return fit.sort((a, b) => Math.abs(Math.log((w * a) / want)) - Math.abs(Math.log((w * b) / want)))[0]!;
  }
  return 1;
}

/**
 * The page of a layout: its limits when the sheet is on them; otherwise (limits copied from another layout — 1059 VDL
 * "lift" kept ALÇADOS' limits, so the page came out blank) the sheet's own drawing and viewports.
 */
export function pageBox(limits: Box | null, content: Box | null): Box | null {
  if (!content) return limits;
  if (!limits) return content;
  const overlaps = content.minX < limits.maxX && content.maxX > limits.minX && content.minY < limits.maxY && content.maxY > limits.minY;
  return overlaps ? limits : content;
}

/** Model point → paper point through a viewport. The view is the model turned by the twist (1059 VDL ALÇADOS, 90°: model (2 490, 348) is view (−348, 2 490)). */
export function modelToPaper(v: Viewport): (x: number, y: number) => [number, number] {
  const s = v.h / v.viewH;
  const r = (v.twist * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return (x, y) => {
    const dx = x - v.targetX;
    const dy = y - v.targetY;
    return [v.cx + s * (cos * dx - sin * dy - v.viewCx), v.cy + s * (sin * dx + cos * dy - v.viewCy)];
  };
}

export function pathBox(pts: number[]): Box {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i < pts.length; i += 2) {
    b.minX = Math.min(b.minX, pts[i]!);
    b.maxX = Math.max(b.maxX, pts[i]!);
    b.minY = Math.min(b.minY, pts[i + 1]!);
    b.maxY = Math.max(b.maxY, pts[i + 1]!);
  }
  return b;
}

/**
 * Separate sheets in one layout: groups of touching boxes (each sheet's frame holds its whole content). Split only
 * when there are two or more sheet-sized groups and some of them lie off the print area (limits) — a layout whose
 * drawings all sit on its sheet stays one page. Order: top to bottom, then left to right.
 */
export function splitSheets(limits: Box | null, boxes: Box[]): Box[] {
  const ok = boxes.filter((b) => Number.isFinite(b.minX) && b.maxX >= b.minX && b.maxY >= b.minY);
  if (ok.length < 2) return [];
  const all = ok.reduce((a, b) => union(a, b));
  const tol = 0.004 * Math.max(all.maxX - all.minX, all.maxY - all.minY);
  const touch = (a: Box, b: Box) => a.minX <= b.maxX + tol && b.minX <= a.maxX + tol && a.minY <= b.maxY + tol && b.minY <= a.maxY + tol;
  let groups: Box[] = [];
  for (const b of ok) {
    let g = b;
    const rest: Box[] = [];
    for (const c of groups) if (touch(c, g)) g = union(c, g); else rest.push(c);
    groups = [...rest, g];
  }
  for (let merged = true; merged; ) {
    merged = false;
    outer: for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++)
        if (touch(groups[i]!, groups[j]!)) {
          groups[i] = union(groups[i]!, groups[j]!);
          groups.splice(j, 1);
          merged = true;
          break outer;
        }
  }
  const area = (b: Box) => (b.maxX - b.minX) * (b.maxY - b.minY);
  const biggest = Math.max(...groups.map(area));
  const sheets = groups.filter((g) => area(g) >= 0.25 * biggest);
  if (sheets.length < 2) return [];
  // Only with a known print area: without one (Lote 18, limits never set) a sheet's separate drawings aren't separate sheets.
  if (!limits) return [];
  const off = (g: Box) => g.maxX <= limits.minX || g.minX >= limits.maxX || g.maxY <= limits.minY || g.minY >= limits.maxY;
  if (!sheets.some(off)) return [];
  const h = Math.min(...sheets.map((g) => g.maxY - g.minY));
  return sheets.sort((a, b) => (Math.abs(a.maxY - b.maxY) > h / 2 ? b.maxY - a.maxY : a.minX - b.minX));
}

const union = (a: Box, b: Box): Box => ({ minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) });

/** A sheet's drawing title from its title block ("DESENHO: PLANTA DO PISO 0"). */
export function sheetTitle(texts: CadText[]): string | null {
  for (const t of texts) {
    const all = t.lines.map((l) => l.trim()).filter(Boolean);
    const at = all.findIndex((l) => /^desenho\s*:/i.test(l));
    if (at < 0) continue;
    const title = [all[at]!.replace(/^desenho\s*:\s*/i, ''), ...all.slice(at + 1)].filter(Boolean).join(' ').trim();
    if (title) return title;
  }
  return null;
}

/** AutoCAD's factory limits (0,0 – 12,9), left when nobody set them. */
export const isDefaultLimits = (b: Box | null) => !!b && b.minX === 0 && b.minY === 0 && b.maxX === 12 && b.maxY === 9;

/** Group code / value pairs of a DXF text. */
function* pairs(text: string): Generator<[number, string]> {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i += 2) yield [Number(lines[i]!.trim()), lines[i + 1]!.trim()];
}

/** VIEWPORTs, LAYOUT objects and the block-record / layer handles, read straight from the DXF text. */
export function scanLayouts(text: string): { viewports: Viewport[]; layouts: LayoutInfo[]; blockNames: Map<string, string>; layerNames: Map<string, string> } {
  const viewports: Viewport[] = [];
  const layouts: LayoutInfo[] = [];
  const blockNames = new Map<string, string>();
  const layerNames = new Map<string, string>();
  let kind = '';
  let cur: Record<string, string | string[]> = {};
  let sub = '';
  const flush = () => {
    if (kind === 'VIEWPORT') {
      const n = (k: string, d = 0) => (cur[k] !== undefined ? Number(cur[k]) : d);
      viewports.push({
        owner: String(cur['330'] ?? ''),
        id: n('69'),
        cx: n('10'),
        cy: n('20'),
        w: n('40'),
        h: n('41'),
        viewCx: n('12'),
        viewCy: n('22'),
        viewH: n('45'),
        targetX: n('17'),
        targetY: n('27'),
        twist: n('51'),
        on: n('68', 1) !== 0,
        frozen: (cur['341'] as string[] | undefined) ?? [],
      });
    } else if (kind === 'LAYOUT') {
      const n = (k: string) => (cur[k] !== undefined ? Number(cur[k]) : NaN);
      const lim = [n('L10'), n('L20'), n('L11'), n('L21')];
      const pw = n('44');
      const ph = n('45');
      const rot = n('73');
      layouts.push({
        name: String(cur['L1'] ?? ''),
        tab: n('L71') || 0,
        block: String(cur['L330'] ?? ''),
        limits: lim.every(Number.isFinite) && lim[2]! > lim[0]! ? { minX: lim[0]!, minY: lim[1]!, maxX: lim[2]!, maxY: lim[3]! } : null,
        paperMm: pw > 0 && ph > 0 ? (rot === 1 || rot === 3 ? { w: ph, h: pw } : { w: pw, h: ph }) : null,
      });
    } else if (kind === 'BLOCK_RECORD' && cur['5']) blockNames.set(String(cur['5']), String(cur['2'] ?? ''));
    else if (kind === 'LAYER' && cur['5']) layerNames.set(String(cur['5']), String(cur['2'] ?? ''));
  };
  for (const [code, value] of pairs(text)) {
    if (code === 0) {
      flush();
      kind = value;
      cur = {};
      sub = '';
      continue;
    }
    if (kind !== 'VIEWPORT' && kind !== 'LAYOUT' && kind !== 'BLOCK_RECORD' && kind !== 'LAYER') continue;
    if (code === 100) {
      sub = value;
      continue;
    }
    // A LAYOUT repeats codes in its plot settings and layout parts: keep the layout part's apart.
    const key = kind === 'LAYOUT' && sub === 'AcDbLayout' ? `L${code}` : String(code);
    if (kind === 'VIEWPORT' && code === 341) (cur['341'] = (cur['341'] as string[] | undefined) ?? []).push(value as never);
    else if (cur[key] === undefined) cur[key] = value;
  }
  flush();
  return { viewports, layouts, blockNames, layerNames };
}

const STD = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000];
const nice = (r: number) => STD.find((s) => Math.abs(s - r) / s < 0.01) ?? Math.round(r * 100) / 100;

/** A polyline clipped to a rectangle (Liang–Barsky per piece): the parts inside. */
export function clipPolyline(pts: number[], closed: boolean, b: Box): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  const ring = closed && pts.length >= 6 ? [...pts, pts[0]!, pts[1]!] : pts;
  for (let i = 0; i + 3 < ring.length; i += 2) {
    let [x0, y0, x1, y1] = [ring[i]!, ring[i + 1]!, ring[i + 2]!, ring[i + 3]!];
    let t0 = 0;
    let t1 = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    let ok = true;
    for (const [p, q] of [
      [-dx, x0 - b.minX],
      [dx, b.maxX - x0],
      [-dy, y0 - b.minY],
      [dy, b.maxY - y0],
    ] as [number, number][]) {
      if (p === 0) {
        if (q < 0) ok = false;
      } else {
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (!ok || t0 > t1) {
      if (run.length >= 4) out.push(run);
      run = [];
      continue;
    }
    const ax = x0 + t0 * dx;
    const ay = y0 + t0 * dy;
    x1 = x0 + t1 * dx;
    y1 = y0 + t1 * dy;
    x0 = ax;
    y0 = ay;
    const last = run.length ? [run[run.length - 2]!, run[run.length - 1]!] : null;
    if (!last || Math.abs(last[0]! - x0) > 1e-9 || Math.abs(last[1]! - y0) > 1e-9) {
      if (run.length >= 4) out.push(run);
      run = [x0, y0];
    }
    run.push(x1, y1);
    if (t1 < 1) {
      out.push(run);
      run = [];
    }
  }
  if (run.length >= 4) out.push(run);
  return out;
}

/** Model space and every paper layout of a DXF, each layout drawn with its viewports. */
export function readDxfLayouts(text: string): { model: CadDrawing; modelUnitMm: number | null; layouts: DxfLayout[] } {
  const dxf = parseDxf(text);
  const model = drawingFrom(dxf, dxf.entities ?? [], (e) => !e.inPaperSpace);
  const modelUnitMm = guessUnitMm(model) ?? unitMm(model.insUnits);
  const scan = scanLayouts(text);
  const byBlockName = new Map([...scan.blockNames].map(([h, n]) => [n.toLowerCase(), h]));
  const layouts: DxfLayout[] = [];
  for (const L of scan.layouts.sort((a, b) => a.tab - b.tab)) {
    const blockName = scan.blockNames.get(L.block) ?? '';
    if (!blockName || /^\*model_space$/i.test(blockName)) continue;
    // The active layout's entities are in ENTITIES (paper space); the others in their *Paper_Space block.
    const active = /^\*paper_space$/i.test(blockName);
    const ents: Ent[] = active ? (dxf.entities ?? []) : (dxf.blocks?.[blockName]?.entities ?? []);
    const paper = drawingFrom(dxf, ents, active ? (e) => !!e.inPaperSpace : () => true);
    const owner = byBlockName.get(blockName.toLowerCase()) ?? L.block;
    // Viewport 1 of a layout is the paper itself; viewports switched off show nothing.
    const vps = scan.viewports.filter((v) => v.owner === owner && v.id !== 1 && v.on && v.w > 0 && v.h > 0 && v.viewH > 0);
    // Limits never set (AutoCAD's 0,0 – 12,9) say nothing about the sheet (Lote 18: an A3 drawn in metres).
    const limits = isDefaultLimits(L.limits) ? null : L.limits;
    const paths: CadPath[] = [...paper.paths];
    const texts: CadText[] = [...paper.texts];
    for (const v of vps) {
      const s = v.h / v.viewH;
      const toPaper = modelToPaper(v);
      const box: Box = { minX: v.cx - v.w / 2, minY: v.cy - v.h / 2, maxX: v.cx + v.w / 2, maxY: v.cy + v.h / 2 };
      const frozen = new Set(v.frozen.map((h) => scan.layerNames.get(h)).filter(Boolean));
      for (const p of model.paths) {
        if (frozen.has(p.layer)) continue;
        const moved: number[] = [];
        for (let i = 0; i < p.pts.length; i += 2) moved.push(...toPaper(p.pts[i]!, p.pts[i + 1]!));
        for (const part of clipPolyline(moved, p.closed, box)) paths.push({ ...p, pts: part, closed: false });
      }
      for (const t of model.texts) {
        if (frozen.has(t.layer)) continue;
        const [x, y] = toPaper(t.x, t.y);
        if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
        texts.push({ ...t, x, y, height: t.height * s, rotation: t.rotation + v.twist });
      }
    }
    const main = [...vps].sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const boxes = [paper.extents, ...vps.map((v) => ({ minX: v.cx - v.w / 2, minY: v.cy - v.h / 2, maxX: v.cx + v.w / 2, maxY: v.cy + v.h / 2 }))].filter((b): b is Box => !!b);
    const content = boxes.length
      ? { minX: Math.min(...boxes.map((b) => b.minX)), minY: Math.min(...boxes.map((b) => b.minY)), maxX: Math.max(...boxes.map((b) => b.maxX)), maxY: Math.max(...boxes.map((b) => b.maxY)) }
      : null;
    const page = pageBox(limits, content);
    // The limits matching the plot size exactly settle the unit (PLANTAS: 1,15 units on a 1 150 mm sheet); otherwise
    // the size of the page actually used.
    const paperUnit = exactPaperUnit(L.paperMm, limits) ?? paperUnitOf(L.paperMm, page);
    const ratio = main && modelUnitMm ? nice((modelUnitMm * main.viewH) / main.h / paperUnit) : null;
    const used = new Set([...paths.map((p) => p.layer), ...texts.map((t) => t.layer)]);
    const layerInfo = new Map([...model.layers, ...paper.layers].map((l) => [l.name, l]));
    const extents = page ?? paper.extents;
    const vpBoxes = vps.map((v) => ({ v, box: { minX: v.cx - v.w / 2, minY: v.cy - v.h / 2, maxX: v.cx + v.w / 2, maxY: v.cy + v.h / 2 } }));
    const sheets = splitSheets(
      limits,
      [...paper.paths.map((p) => pathBox(p.pts)), ...vpBoxes.map((b) => b.box)],
    );
    if (sheets.length > 1) {
      // Several whole sheets laid out side by side in one layout (1059 VDL PLANTAS: five plans, each in its own frame
      // and title block, only the first on the print area): one page each.
      const names = new Set<string>();
      sheets.forEach((box, i) => {
        const inBox = (x: number, y: number) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
        const ps = paths.filter((p) => { const b = pathBox(p.pts); return inBox((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2); });
        const ts = texts.filter((t) => inBox(t.x, t.y));
        const own = vpBoxes.filter((b) => inBox((b.box.minX + b.box.maxX) / 2, (b.box.minY + b.box.maxY) / 2)).map((b) => b.v);
        const big = own.sort((a, b) => b.w * b.h - a.w * a.h)[0];
        let name = `${L.name} – ${sheetTitle(ts) ?? i + 1}`;
        for (let n = 2; names.has(name); n++) name = `${L.name} – ${sheetTitle(ts) ?? i + 1} (${n})`;
        names.add(name);
        const usedHere = new Set([...ps.map((p) => p.layer), ...ts.map((t) => t.layer)]);
        layouts.push({
          ...L,
          name,
          drawing: { ...paper, paths: ps, texts: ts, extents: box, mainExtents: box, layers: [...usedHere].map((n) => layerInfo.get(n) ?? { name: n, aci: 7, hidden: false }) },
          ratio: big && modelUnitMm ? nice((modelUnitMm * big.viewH) / big.h / paperUnit) : null,
          viewports: own.length,
          paperUnitMm: paperUnit,
          sheet: true,
        });
      });
      continue;
    }
    layouts.push({
      ...L,
      name: L.name,
      drawing: { ...paper, paths, texts, extents, mainExtents: extents, layers: [...used].map((n) => layerInfo.get(n) ?? { name: n, aci: 7, hidden: false }) },
      ratio,
      viewports: vps.length,
      paperUnitMm: paperUnit,
      // A sheet someone laid out: its own frame / title block, or views at a drawing scale. AutoCAD's untouched
      // "Layout1" (one automatic view of everything at 1:1 404) is not — the file then opens on the model.
      sheet: paper.paths.length > 0 || (ratio !== null && STD.some((x) => Math.abs(x - ratio) / x < 0.01)),
    });
  }
  return { model, modelUnitMm, layouts };
}
