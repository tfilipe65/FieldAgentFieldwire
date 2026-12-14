import DxfParser from 'dxf-parser';

/**
 * A DXF drawing (from a DWG through the ODA File Converter, or a DXF as it is) flattened for printing to a
 * vector PDF (Tony, 15/10/2026: DWG drawings in the takeoff). Model space only; blocks (and dimension blocks)
 * expanded; arcs, circles, ellipses, bulges and splines turned into short straight pieces; mirrored entities
 * (extrusion 0,0,-1) put the right way round. Hatches aren't read (they'd hide the lines underneath).
 */

export interface CadPath {
  layer: string;
  /** ACI colour index (1–255) after BYLAYER / BYBLOCK. */
  aci: number;
  /** x, y pairs in drawing units. */
  pts: number[];
  closed: boolean;
}

export interface CadText {
  layer: string;
  aci: number;
  x: number;
  y: number;
  height: number;
  /** Degrees, anticlockwise. */
  rotation: number;
  lines: string[];
  /** 0 left, 1 centre, 2 right. */
  h: 0 | 1 | 2;
  /** 0 baseline, 1 bottom, 2 middle, 3 top (of the first line). */
  v: 0 | 1 | 2 | 3;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CadLayer {
  name: string;
  aci: number;
  /** Off or frozen in the drawing. */
  hidden: boolean;
}

export interface CadDrawing {
  /** $INSUNITS: 0 unitless, 1 in, 4 mm, 5 cm, 6 m … */
  insUnits: number;
  layers: CadLayer[];
  paths: CadPath[];
  texts: CadText[];
  extents: Box | null;
  /**
   * Where the drawing really is: the extents without the few stray bits far away (Tony's Lote 19: a handful of
   * objects 400 m below the plans stretched the sheet). The middle 99,6 % of the lines, widened by 10 %.
   */
  mainExtents: Box | null;
  /** Median text height in drawing units (0,15 → metres; 150 → mm), for guessing the units. */
  textHeight: number | null;
  /** Entities skipped, by type (HATCH, IMAGE …) — shown on the import screen. */
  skipped: Record<string, number>;
}

/** Millimetres per drawing unit for $INSUNITS; null when the drawing doesn't say. */
export function unitMm(insUnits: number): number | null {
  return ({ 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100 } as Record<number, number>)[insUnits] ?? null;
}

type M = [number, number, number, number, number, number]; // x' = a x + c y + e, y' = b x + d y + f
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const translate = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const rotate = (deg: number): M => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};
const scale = (sx: number, sy: number): M => [sx, 0, 0, sy, 0, 0];
const MIRROR: M = [-1, 0, 0, 1, 0, 0];

const STEP = Math.PI / 36; // 5° per piece

function arcPts(cx: number, cy: number, r: number, a0: number, a1: number): number[] {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const n = Math.max(2, Math.min(72, Math.ceil(sweep / STEP)));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}

/** A polyline with bulges (arcs between vertices). */
function bulgePts(vs: { x: number; y: number; bulge?: number }[], closed: boolean): number[] {
  const out: number[] = [];
  const n = vs.length;
  for (let i = 0; i < n; i++) {
    const p = vs[i]!;
    if (i === 0) out.push(p.x, p.y);
    const last = i === n - 1;
    if (last && !closed) break;
    const q = vs[(i + 1) % n]!;
    const b = p.bulge ?? 0;
    if (Math.abs(b) > 1e-9) {
      const theta = 4 * Math.atan(b);
      const chord = Math.hypot(q.x - p.x, q.y - p.y);
      if (chord > 0) {
        const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2;
        const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
        // Centre is to the left of p→q for a positive bulge under 180°.
        const ux = (q.x - p.x) / chord;
        const uy = (q.y - p.y) / chord;
        const side = (b > 0 ? 1 : -1) * (Math.abs(theta) > Math.PI ? -1 : 1);
        const cx = mx - uy * h * side;
        const cy = my + ux * h * side;
        const a0 = Math.atan2(p.y - cy, p.x - cx);
        const pieces = Math.max(2, Math.ceil(Math.abs(theta) / STEP));
        for (let k = 1; k <= pieces; k++) {
          const a = a0 + (theta * k) / pieces;
          out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
        continue;
      }
    }
    if (!(last && closed)) out.push(q.x, q.y);
  }
  return out;
}

/** de Boor evaluation of a B-spline, sampled. */
function splinePts(ctrl: { x: number; y: number }[], knots: number[] | undefined, degree: number): number[] {
  const n = ctrl.length;
  if (n < 2) return [];
  const p = Math.min(degree || 3, n - 1);
  const k = knots && knots.length === n + p + 1 ? knots : [...Array(p + 1).fill(0), ...Array.from({ length: n - p - 1 }, (_, i) => i + 1), ...Array(p + 1).fill(n - p)];
  const t0 = k[p]!;
  const t1 = k[n]!;
  const samples = Math.min(400, Math.max(8, n * 8));
  const out: number[] = [];
  for (let s = 0; s <= samples; s++) {
    const t = s === samples ? t1 - 1e-9 : t0 + ((t1 - t0) * s) / samples;
    let span = p;
    while (span < n - 1 && t >= k[span + 1]!) span++;
    const d = Array.from({ length: p + 1 }, (_, j) => ({ ...ctrl[span - p + j]! }));
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const i = span - p + j;
        const den = k[i + p - r + 1]! - k[i]!;
        const a = den ? (t - k[i]!) / den : 0;
        d[j] = { x: (1 - a) * d[j - 1]!.x + a * d[j]!.x, y: (1 - a) * d[j - 1]!.y + a * d[j]!.y };
      }
    out.push(d[p]!.x, d[p]!.y);
  }
  return out;
}

/** MTEXT / TEXT codes → plain lines (%%c Ø, %%d °, %%p ±, \P new line, formatting dropped). */
export function plainText(s: string): string[] {
  const t = s
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '')
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\[Pp]/g, '\n')
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, '$1/$2')
    .replace(/\\[ACFfHQTWpLlOoKk][^;\\{}]*;?/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\~/g, ' ')
    .replace(/\\\\/g, '\\')
    .replace(/[{}]/g, '');
  return t.split('\n').map((l) => l.trimEnd());
}

export interface Ent {
  type: string;
  layer?: string;
  colorIndex?: number;
  inPaperSpace?: boolean;
  [k: string]: unknown;
}
type P3 = { x: number; y: number; z?: number };

export type ParsedDxf = {
  header?: Record<string, unknown>;
  tables?: { layer?: { layers?: Record<string, { name: string; colorIndex?: number; visible?: boolean; frozen?: boolean }> } };
  blocks?: Record<string, { name: string; position?: P3; entities?: Ent[] }>;
  entities?: Ent[];
};

export function parseDxf(text: string): ParsedDxf {
  const dxf = new DxfParser().parseSync(text) as unknown as ParsedDxf | null;
  if (!dxf) throw new Error('This file could not be read as a DXF drawing.');
  return dxf;
}

/** The model space of a DXF (as it was, 15/10/2026). */
export function readDxf(text: string): CadDrawing {
  const dxf = parseDxf(text);
  return drawingFrom(dxf, dxf.entities ?? [], (e) => !e.inPaperSpace);
}

/**
 * A drawing from a list of entities: the model space, or one paper layout's own entities (Tony, 21/11/2026: layouts).
 * `keep` picks the top-level entities; those inside blocks always come along with their INSERT.
 */
export function drawingFrom(dxf: ParsedDxf, top: Ent[], keep: (e: Ent) => boolean): CadDrawing {
  const layerTable = dxf.tables?.layer?.layers ?? {};
  const layerAci = new Map(Object.values(layerTable).map((l) => [l.name, Math.abs(l.colorIndex ?? 7) || 7]));
  const paths: CadPath[] = [];
  const texts: CadText[] = [];
  const skipped: Record<string, number> = {};
  const used = new Set<string>();

  const walk = (ents: Ent[], m: M, insLayer: string | null, insAci: number, depth: number) => {
    for (const e of ents) {
      if (depth === 0 && !keep(e)) continue;
      // Layer "0" inside a block takes the insert's layer; BYBLOCK (0) the insert's colour; BYLAYER (256) the layer's.
      const layer = insLayer && (!e.layer || e.layer === '0') ? insLayer : (e.layer ?? '0');
      const ci = e.colorIndex;
      const aci = ci === undefined || ci === 256 ? (layerAci.get(layer) ?? 7) : ci === 0 ? insAci : Math.abs(ci);
      const ocsMirror = (e.extrusionDirectionZ as number | undefined) !== undefined ? (e.extrusionDirectionZ as number) < 0 : ((e.extrusionDirection as P3 | undefined)?.z ?? 1) < 0;
      const mm = ocsMirror ? mul(m, MIRROR) : m;
      const add = (pts: number[], closed: boolean, mx: M = mm) => {
        if (pts.length < 4) return;
        const out: number[] = [];
        for (let i = 0; i < pts.length; i += 2) {
          const [x, y] = ap(mx, pts[i]!, pts[i + 1]!);
          // A broken entity (scan of 55 DWGs, 13/12/2026: one gave NaN) loses that point, not the page.
          if (Number.isFinite(x) && Number.isFinite(y)) out.push(x, y);
        }
        if (out.length < 4) return;
        paths.push({ layer, aci, pts: out, closed });
        used.add(layer);
      };
      switch (e.type) {
        case 'LINE': {
          const v = e.vertices as P3[];
          if (v?.length >= 2) add([v[0]!.x, v[0]!.y, v[1]!.x, v[1]!.y], false, m);
          break;
        }
        case 'LWPOLYLINE':
        case 'POLYLINE': {
          if (e.isPolyfaceMesh || e.is3dPolygonMesh) break;
          const v = (e.vertices as (P3 & { bulge?: number })[]) ?? [];
          const closed = !!e.shape;
          add(bulgePts(v, closed), closed, e.type === 'POLYLINE' && (e.is3dPolyline as boolean) ? m : mm);
          break;
        }
        case 'ARC': {
          const c = e.center as P3;
          add(arcPts(c.x, c.y, e.radius as number, e.startAngle as number, e.endAngle as number), false);
          break;
        }
        case 'CIRCLE': {
          const c = e.center as P3;
          add(arcPts(c.x, c.y, e.radius as number, 0, 2 * Math.PI), true);
          break;
        }
        case 'ELLIPSE': {
          const c = e.center as P3;
          const a = e.majorAxisEndPoint as P3;
          const ratio = (e.axisRatio as number) || 1;
          const s0 = (e.startAngle as number) ?? 0;
          let s1 = (e.endAngle as number) ?? 2 * Math.PI;
          if (s1 <= s0) s1 += 2 * Math.PI;
          const n = Math.max(8, Math.ceil((s1 - s0) / STEP));
          const pts: number[] = [];
          for (let i = 0; i <= n; i++) {
            const t = s0 + ((s1 - s0) * i) / n;
            pts.push(c.x + a.x * Math.cos(t) - a.y * ratio * Math.sin(t), c.y + a.y * Math.cos(t) + a.x * ratio * Math.sin(t));
          }
          add(pts, false);
          break;
        }
        case 'SPLINE': {
          const fit = e.fitPoints as P3[] | undefined;
          const ctrl = e.controlPoints as P3[] | undefined;
          const pts = ctrl && ctrl.length >= 2 ? splinePts(ctrl, e.knotValues as number[] | undefined, e.degreeOfSplineCurve as number) : (fit ?? []).flatMap((p) => [p.x, p.y]);
          add(pts, !!e.closed, m);
          break;
        }
        case 'SOLID':
        case '3DFACE': {
          const v = (e.points ?? e.vertices) as P3[] | undefined;
          if (v && v.length >= 3) {
            const order = e.type === 'SOLID' && v.length === 4 ? [v[0]!, v[1]!, v[3]!, v[2]!] : v;
            add(order.flatMap((p) => [p.x, p.y]), true, e.type === 'SOLID' ? mm : m);
          }
          break;
        }
        case 'TEXT':
        case 'MTEXT':
        case 'ATTRIB': {
          const isM = e.type === 'MTEXT';
          const raw = (e.text as string) ?? '';
          if (!raw.trim()) break;
          let h: 0 | 1 | 2 = 0;
          let v: 0 | 1 | 2 | 3 = 0;
          let at = (isM ? e.position : e.startPoint) as P3 | undefined;
          if (isM) {
            const ap0 = ((e.attachmentPoint as number) || 1) - 1;
            h = (ap0 % 3) as 0 | 1 | 2;
            v = ([3, 2, 1] as const)[Math.floor(ap0 / 3)]!;
          } else {
            const ha = (e.halign as number) ?? 0;
            const va = (e.valign as number) ?? 0;
            if (ha || va) {
              at = (e.endPoint as P3 | undefined) ?? at;
              h = ha === 1 || ha === 4 ? 1 : ha === 2 ? 2 : 0;
              v = ha === 4 ? 2 : (Math.min(3, va) as 0 | 1 | 2 | 3);
            }
          }
          if (!at) break;
          let rot = (e.rotation as number) ?? 0;
          if (isM && e.directionVector) {
            const d = e.directionVector as P3;
            rot = (Math.atan2(d.y, d.x) * 180) / Math.PI;
          }
          const [x, y] = ap(mm, at.x, at.y);
          // The block's own rotation and scale act on the text too (mirroring left out, so it stays readable).
          const sx = Math.hypot(m[0], m[1]);
          const angle = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
          const height = ((isM ? (e.height as number) : (e.textHeight as number)) || 1) * sx;
          texts.push({ layer, aci, x, y, height, rotation: rot + angle, lines: plainText(raw), h, v });
          used.add(layer);
          break;
        }
        case 'INSERT':
        case 'DIMENSION': {
          const name = (e.type === 'INSERT' ? e.name : e.block) as string | undefined;
          const blk = name ? dxf.blocks?.[name] : undefined;
          if (!blk?.entities?.length || depth > 8) break;
          const base = blk.position ?? { x: 0, y: 0 };
          if (e.type === 'DIMENSION') {
            walk(blk.entities, m, layer, aci, depth + 1);
            break;
          }
          const pos = (e.position as P3) ?? { x: 0, y: 0 };
          const cols = Math.max(1, (e.columnCount as number) || 1);
          const rows = Math.max(1, (e.rowCount as number) || 1);
          for (let r = 0; r < rows; r++)
            for (let c = 0; c < cols; c++) {
              const local = mul(mul(mul(translate(pos.x, pos.y), rotate((e.rotation as number) || 0)), translate(c * ((e.columnSpacing as number) || 0), r * ((e.rowSpacing as number) || 0))), mul(scale((e.xScale as number) ?? 1, (e.yScale as number) ?? 1), translate(-base.x, -base.y)));
              walk(blk.entities, mul(mm, local), layer, aci, depth + 1);
            }
          break;
        }
        case 'POINT':
        case 'ATTDEF':
        case 'VIEWPORT':
          break;
        default:
          skipped[e.type] = (skipped[e.type] ?? 0) + 1;
      }
    }
  };
  walk(top, I, null, 7, 0);

  let ext: CadDrawing['extents'] = null;
  const grow = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!ext) ext = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      ext.minX = Math.min(ext.minX, x);
      ext.minY = Math.min(ext.minY, y);
      ext.maxX = Math.max(ext.maxX, x);
      ext.maxY = Math.max(ext.maxY, y);
    }
  };
  for (const p of paths) for (let i = 0; i < p.pts.length; i += 2) grow(p.pts[i]!, p.pts[i + 1]!);
  for (const t of texts) grow(t.x, t.y);

  const layers: CadLayer[] = [...used].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((name) => {
    const l = layerTable[name];
    // Defpoints is never printed by AutoCAD; off by default here too.
    return { name, aci: layerAci.get(name) ?? 7, hidden: name.toLowerCase() === 'defpoints' || (!!l && (l.visible === false || !!l.frozen)) };
  });
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of paths) for (let i = 0; i < p.pts.length; i += 2) {
    xs.push(p.pts[i]!);
    ys.push(p.pts[i + 1]!);
  }
  let main: Box | null = null;
  if (xs.length > 50) {
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))]!;
    const [x0, x1, y0, y1] = [q(xs, 0.002), q(xs, 0.998), q(ys, 0.002), q(ys, 0.998)];
    const mx = (x1 - x0) * 0.1;
    const my = (y1 - y0) * 0.1;
    const e = ext as Box | null;
    if (e) main = { minX: Math.max(e.minX, x0 - mx), minY: Math.max(e.minY, y0 - my), maxX: Math.min(e.maxX, x1 + mx), maxY: Math.min(e.maxY, y1 + my) };
  }
  const hs = texts.map((t) => t.height).filter((h) => h > 0).sort((a, b) => a - b);
  return {
    insUnits: Number((dxf.header?.['$INSUNITS'] as number | undefined) ?? 0),
    layers,
    paths,
    texts,
    extents: ext,
    mainExtents: main ?? ext,
    textHeight: hs.length ? hs[Math.floor(hs.length / 2)]! : null,
    skipped,
  };
}

/**
 * The units the drawing reads as, whatever the file claims (Tony's Lote 19 says millimetres but is drawn in metres):
 * text on a plan is 40–600 mm tall in real size (1,5–5 mm on paper at 1:20–1:200): 0,04–0,6 in metres, 4–60 in cm, 40–600 in mm.
 * Without text, the size of the drawing: a building or plot is 3 m – 2 km across.
 */
export function guessUnitMm(d: Pick<CadDrawing, 'textHeight' | 'mainExtents'>): number | null {
  const h = d.textHeight;
  if (h) {
    const realMm = (u: number) => h * u;
    const fits = [1000, 10, 1].find((u) => realMm(u) >= 40 && realMm(u) <= 600);
    if (fits) return fits;
  }
  const e = d.mainExtents;
  if (!e) return null;
  const size = Math.max(e.maxX - e.minX, e.maxY - e.minY);
  return [1000, 10, 1].find((u) => size * u >= 3000 && size * u <= 2_000_000) ?? null;
}
