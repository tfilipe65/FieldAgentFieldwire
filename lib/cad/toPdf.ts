import { closePath, degrees, lineTo, moveTo, PDFDocument, popGraphicsState, pushGraphicsState, rgb, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, StandardFonts, stroke, type PDFFont, type PDFOperator } from 'pdf-lib';
import { MM_PER_PDF_UNIT, PAPER_MM, PRESET_RATIOS } from './scale';
import type { Box, CadDrawing } from './dxf';

/**
 * A DXF drawing printed to a one-page vector PDF at 1:ratio (Tony, 15/10/2026), so the takeoff measures it like
 * any PDF — with its scale already known: real mm per PDF unit = ratio × 25,4 / 72, exact, no calibration.
 */

export interface CadPdfOptions {
  /** Real mm per drawing unit (from $INSUNITS, or chosen on import). */
  unitMm: number;
  ratio: number;
  /** Layers to print. */
  layers: Set<string>;
  /** Drawing colours (darkened for white paper) or all black. */
  colour: boolean;
  title?: string;
  /** The part of the drawing to print (default: all of it). */
  extents?: Box;
}

const MARGIN = 28; // pt (10 mm)

const outside = (pts: number[], b: Box) => {
  for (let i = 0; i < pts.length; i += 2) if (pts[i]! >= b.minX && pts[i]! <= b.maxX && pts[i + 1]! >= b.minY && pts[i + 1]! <= b.maxY) return false;
  return true;
};

/** Paper size in mm of a drawing at 1:ratio, margins included. */
export function paperMm(d: CadDrawing, unitMm: number, ratio: number, box?: Box | null): { w: number; h: number } | null {
  const e = box ?? d.extents;
  if (!e) return null;
  const m = (2 * MARGIN * MM_PER_PDF_UNIT);
  return { w: ((e.maxX - e.minX) * unitMm) / ratio + m, h: ((e.maxY - e.minY) * unitMm) / ratio + m };
}

/**
 * The scale to print at. With text: the scale the drawing was made for — its text is about 2,5 mm on paper — so a
 * plan with 16 cm text comes in at 1:100 (Tony's Lote 19), even if the sheet gets long; capped so the page stays
 * within a PDF page's 5 m. Without text: the usual scale that fits A1 (else A0).
 */
export function suggestRatio(d: CadDrawing, unitMm: number, box?: Box | null): number {
  const usual = [20, 50, 100, 200, 500, 1000];
  const longMm = (r: number) => {
    const p = paperMm(d, unitMm, r, box);
    return p ? Math.max(p.w, p.h) : 0;
  };
  if (d.textHeight) {
    const fromText = (d.textHeight * unitMm) / 2.5;
    const r = usual.find((x) => x >= fromText * 0.7 && longMm(x) <= 5000);
    if (r) return r;
  }
  const fits = (r: number, paper: 'A1' | 'A0') => {
    const p = paperMm(d, unitMm, r, box);
    if (!p) return true;
    const { long, short } = PAPER_MM[paper];
    return Math.max(p.w, p.h) <= long && Math.min(p.w, p.h) <= short;
  };
  return usual.slice(1).find((r) => fits(r, 'A1')) ?? PRESET_RATIOS.find((r) => r >= 20 && fits(r, 'A0')) ?? 5000;
}

/** AutoCAD colour index → RGB (the 9 basic colours exactly, the rest approximated from the ACI wheel). */
export function aciRgb(aci: number): [number, number, number] {
  const basic: Record<number, [number, number, number]> = { 1: [255, 0, 0], 2: [255, 255, 0], 3: [0, 255, 0], 4: [0, 255, 255], 5: [0, 0, 255], 6: [255, 0, 255], 7: [0, 0, 0], 8: [128, 128, 128], 9: [192, 192, 192] };
  if (basic[aci]) return basic[aci]!;
  if (aci >= 250) {
    const g = Math.round(51 + (aci - 250) * 40.8);
    return [g, g, g];
  }
  if (aci < 10) return [0, 0, 0];
  const hue = ((Math.floor((aci - 10) / 10) * 15) % 360) / 360;
  const shade = (aci - 10) % 10;
  const v = [1, 1, 0.8, 0.8, 0.65, 0.65, 0.5, 0.5, 0.3, 0.3][shade]!;
  const s = shade % 2 ? 0.5 : 1;
  const f = (n: number) => {
    const k = (n + hue * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}

/** Colours that would vanish on white paper (yellow, cyan, light greys) are darkened. */
function onWhite(c: [number, number, number]): [number, number, number] {
  const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  const k = lum > 0.35 ? 0.35 / lum : 1;
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Helvetica takes WinAnsi only: anything else becomes "?" rather than failing the whole drawing. */
function safeText(font: PDFFont) {
  const ok = new Map<string, boolean>();
  return (s: string) =>
    [...s]
      .map((ch) => {
        if (!ok.has(ch)) {
          try {
            font.encodeText(ch);
            ok.set(ch, true);
          } catch {
            ok.set(ch, false);
          }
        }
        return ok.get(ch) ? ch : ch === 'Ø' || ch === '⌀' ? 'Ø' : '?';
      })
      .join('');
}

export async function cadToPdf(d: CadDrawing, o: CadPdfOptions): Promise<{ bytes: Uint8Array; width: number; height: number; mmPerUnit: number }> {
  const e = o.extents ?? d.extents;
  if (!e) throw new Error('The drawing is empty (nothing in model space).');
  const k = o.unitMm / o.ratio / MM_PER_PDF_UNIT; // PDF units per drawing unit
  const width = (e.maxX - e.minX) * k + 2 * MARGIN;
  const height = (e.maxY - e.minY) * k + 2 * MARGIN;
  if (width > 14400 || height > 14400) throw new Error(`At 1:${o.ratio} the drawing would be ${Math.round(width * MM_PER_PDF_UNIT)} × ${Math.round(height * MM_PER_PDF_UNIT)} mm, too big for a PDF page. Choose a smaller scale (a bigger number).`);
  const X = (x: number) => Math.round(((x - e.minX) * k + MARGIN) * 1000) / 1000;
  const Y = (y: number) => Math.round(((y - e.minY) * k + MARGIN) * 1000) / 1000;

  const pdf = await PDFDocument.create();
  pdf.setTitle(o.title ?? 'Drawing');
  pdf.setProducer('Offsider Estimator');
  const page = pdf.addPage([width, height]);
  const colourOf = (aci: number): [number, number, number] => (o.colour ? onWhite(aciRgb(aci)) : [0, 0, 0]);

  // Lines, grouped by colour; pushed in chunks (a big plan is hundreds of thousands of operators).
  const byColour = new Map<string, number[][]>();
  for (const p of d.paths) {
    if (!o.layers.has(p.layer)) continue;
    if (o.extents && outside(p.pts, e)) continue;
    const key = colourOf(p.aci).map((n) => Math.round(n)).join(',');
    const list = byColour.get(key) ?? [];
    list.push(p.closed ? [...p.pts, Number.NaN] : p.pts);
    byColour.set(key, list);
  }
  const ops: PDFOperator[] = [pushGraphicsState(), setLineWidth(0), setLineCap(1), setLineJoin(1)];
  const flush = () => {
    // In slices: one very long polyline can add more operators than a single call can take.
    while (ops.length) page.pushOperators(...ops.splice(0, 5000));
  };
  for (const [key, list] of byColour) {
    const [r, g, b] = key.split(',').map(Number) as [number, number, number];
    ops.push(setStrokingRgbColor(r / 255, g / 255, b / 255));
    for (const pts of list) {
      const closed = Number.isNaN(pts[pts.length - 1]);
      const n = closed ? pts.length - 1 : pts.length;
      ops.push(moveTo(X(pts[0]!), Y(pts[1]!)));
      for (let i = 2; i + 1 < n; i += 2) ops.push(lineTo(X(pts[i]!), Y(pts[i + 1]!)));
      if (closed) ops.push(closePath());
      ops.push(stroke());
      if (ops.length > 20000) flush();
    }
  }
  ops.push(popGraphicsState());
  flush();

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const clean = safeText(font);
  for (const t of d.texts) {
    if (!o.layers.has(t.layer)) continue;
    if (o.extents && outside([t.x, t.y], e)) continue;
    const size = t.height * k * 1.35; // cap height → font size
    if (size < 0.8) continue; // unreadable at this scale
    const [r, g, b] = colourOf(t.aci);
    const rad = (t.rotation * Math.PI) / 180;
    const lines = t.lines.map(clean);
    const lead = size * 1.25;
    // The given point is the baseline / bottom / middle / top of the block of lines: first line's baseline from it.
    const blockH = lead * (lines.length - 1);
    const base0 = t.v === 3 ? -size * 0.75 : t.v === 2 ? (blockH - size * 0.75) / 2 : t.v === 1 ? blockH : 0;
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      const w = font.widthOfTextAtSize(line, size);
      const dx = t.h === 1 ? -w / 2 : t.h === 2 ? -w : 0;
      const dy = base0 - i * lead;
      page.drawText(line, {
        x: X(t.x) + dx * Math.cos(rad) - dy * Math.sin(rad),
        y: Y(t.y) + dx * Math.sin(rad) + dy * Math.cos(rad),
        size,
        font,
        rotate: degrees(t.rotation),
        color: rgb(r / 255, g / 255, b / 255),
      });
    });
  }

  const bytes = await pdf.save();
  return { bytes, width, height, mmPerUnit: o.ratio * MM_PER_PDF_UNIT };
}
