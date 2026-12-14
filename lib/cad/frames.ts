import type { Box, CadDrawing } from './dxf';
import { pathBox, sheetTitle } from './layouts';

/**
 * Sheets drawn in model space (scan of 55 DWGs, 14/12/2026): 16 of the 42 drawings with no laid-out layout keep their
 * sheets side by side in the model, each inside an A-size frame drawn at the sheet's scale (22 A0 frames at 1:50, or
 * six A1 at 1:100 and one A0 at 1:50). Brought in as one page, they make a 4 m wide sheet; here each frame becomes its
 * own sheet, at its own scale.
 */

export interface ModelFrame {
  box: Box;
  /** "A1" … */
  paper: string;
  /** 1:ratio — the frame is that A size on paper at this scale. */
  ratio: number;
  title: string;
}

/** ISO A sizes, short × long side, mm. */
const ISO: [string, number, number][] = [
  ['A0', 841, 1189],
  ['A1', 594, 841],
  ['A2', 420, 594],
  ['A3', 297, 420],
  ['A4', 210, 297],
];
/** Drawing scales a frame may be drawn at. */
const SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000, 2000, 2500, 5000];

/** Every (paper, scale) a frame of this real size (mm) could be: 2 % either way. */
export function frameFits(wMm: number, hMm: number): { paper: string; ratio: number }[] {
  const [s, l] = wMm < hMm ? [wMm, hMm] : [hMm, wMm];
  const out: { paper: string; ratio: number }[] = [];
  for (const ratio of SCALES)
    for (const [paper, a, b] of ISO) if (Math.abs(s / ratio - a) <= a * 0.02 && Math.abs(l / ratio - b) <= b * 0.02) out.push({ paper, ratio });
  return out;
}

/** Is this closed path a plain rectangle along the axes? */
function rectangle(pts: number[]): Box | null {
  if (pts.length < 8 || pts.length > 12) return null;
  const b = pathBox(pts);
  const e = 1e-6 * (b.maxX - b.minX + b.maxY - b.minY);
  if (!(e > 0)) return null;
  for (let i = 0; i < pts.length; i += 2) {
    const onX = Math.abs(pts[i]! - b.minX) < e || Math.abs(pts[i]! - b.maxX) < e;
    const onY = Math.abs(pts[i + 1]! - b.minY) < e || Math.abs(pts[i + 1]! - b.maxY) < e;
    if (!onX || !onY) return null;
  }
  return b;
}

/** CYPE: "Desenho:" is the project, "Descrição:" the drawing itself. */
const DESCRIPTION_LABEL = /^descri[cç][aã]o\s*:?$/i;
const TITLE_LABEL = /^(desenho|designa[cç][aã]o|t[ií]tulo|drawing|title)\s*:?$/i;
const NUMBER_LABEL = /^(desenho|des\.?)\s*n\.?\s*[º°o]\.?\s*:?$/i;
/** Text that is itself a label, or a value that can't be a title (a number, a date, a scale). */
/** A sentence (a note: "O seu traçado definitivo a ser definido em obra"), not a drawing name. */
const sentence = (s: string) => s.split(/\s+/).length >= 6 && (s.match(/[a-zà-ú]/g)?.length ?? 0) > s.replace(/\s/g, '').length / 2;
const notTitle = (s: string) => s.length > 80 || sentence(s) || /^[-•]/.test(s) || /:\s*$/.test(s) || /^[\d\s.,/:+-]*$/.test(s) || /^(escala|data|scale|date|obra|local|requerente|especialidade)\b/i.test(s);

/**
 * The drawing's name from a title block where the label and its value are separate texts (CYPE "Desenho:", "DESIGNAÇÃO"
 * with the name under it): the nearest text to the right on the same line, or just below. With a "Desenho n.º" the
 * number goes in front ("ESG-06 PORMENOR DE VENTILAÇÕES").
 */
export function titleBlockName(texts: CadDrawing['texts'], frame: Box): string | null {
  const w = frame.maxX - frame.minX;
  const ts = texts.map((t) => ({ t, s: t.lines.map((l) => l.trim()).filter(Boolean).join(' ') })).filter((x) => x.s);
  const valueOf = (label: RegExp, ok: (s: string) => boolean, belowOnly = false) => {
    let best: { s: string; d: number } | null = null;
    for (const l of ts) {
      if (!label.test(l.s)) continue;
      const h = l.t.height || w / 300;
      for (const v of ts) {
        if (v === l || !ok(v.s)) continue;
        const dx = v.t.x - l.t.x;
        const dy = v.t.y - l.t.y;
        const right = !belowOnly && dx > 0 && dx < w * 0.4 && Math.abs(dy) < h * 0.6;
        // CYPE writes the description on the next line, starting well to the right of its label.
        const below = dy < -h * 0.6 && dy > -h * 4 && (belowOnly ? dx > -w * 0.05 && dx < w * 0.3 : Math.abs(dx) < w * 0.25);
        if (!right && !below) continue;
        // On the same line counts far more than near: a value column has the next row close above or below.
        const d = right ? dx + Math.abs(dy) * 20 : Math.abs(dx) + Math.abs(dy) * 2;
        if (!best || d < best.d) best = { s: v.s, d };
      }
    }
    return best?.s ?? null;
  };
  const isLabel = (s: string) => TITLE_LABEL.test(s) || NUMBER_LABEL.test(s) || DESCRIPTION_LABEL.test(s);
  const name = valueOf(DESCRIPTION_LABEL, (s) => !notTitle(s) && !isLabel(s), true) ?? valueOf(TITLE_LABEL, (s) => !notTitle(s) && !isLabel(s));
  if (!name) return null;
  const no = valueOf(NUMBER_LABEL, (s) => !/:\s*$/.test(s) && s.length <= 12 && /\d/.test(s));
  return no && !name.includes(no) ? `${no} ${name}` : name;
}

const inside = (a: Box, b: Box) => a.minX >= b.minX && a.maxX <= b.maxX && a.minY >= b.minY && a.maxY <= b.maxY;
const area = (b: Box) => (b.maxX - b.minX) * (b.maxY - b.minY);

/**
 * The A-size frames in model space, top row first, left to right. A frame inside a bigger one (a legend box) is left
 * out, and so are small ones (under a fifth of the biggest frame) and empty ones. Only worth offering when there are
 * two or more, or one that leaves a good part of the drawing outside it.
 */
export function modelFrames(d: CadDrawing, unitMm: number): ModelFrame[] {
  const found: { box: Box; fits: { paper: string; ratio: number }[] }[] = [];
  for (const p of d.paths) {
    const b = rectangle(p.pts);
    if (!b) continue;
    const fits = frameFits((b.maxX - b.minX) * unitMm, (b.maxY - b.minY) * unitMm);
    // The same frame drawn twice (two layers) counts once.
    if (fits.length && !found.some((f) => Math.abs(f.box.minX - b.minX) + Math.abs(f.box.maxY - b.maxY) < 1e-6 * (b.maxX - b.minX))) found.push({ box: b, fits });
  }
  if (!found.length) return [];
  const biggest = Math.max(...found.map((f) => area(f.box)));
  let frames = found.filter((f) => area(f.box) >= 0.2 * biggest && !found.some((g) => g !== f && inside(f.box, g.box) && area(g.box) > area(f.box) * 1.001));
  // A frame holds a drawing: lines inside it other than the frame itself.
  const boxes = d.paths.map((p) => pathBox(p.pts));
  frames = frames.filter((f) => boxes.filter((b) => inside(b, f.box) && area(b) < area(f.box) * 0.9).length >= 10);
  if (!frames.length) return [];
  if (frames.length === 1 && d.mainExtents && area(frames[0]!.box) >= 0.8 * area(d.mainExtents)) return [];

  // A frame's size fits more than one paper (A0 at 1:50 = A2 at 1:100): the scale most frames share, else the biggest paper.
  const votes = new Map<number, number>();
  for (const f of frames) for (const x of f.fits) votes.set(x.ratio, (votes.get(x.ratio) ?? 0) + 1);
  const pick = (fits: { paper: string; ratio: number }[]) => [...fits].sort((a, b) => (votes.get(b.ratio) ?? 0) - (votes.get(a.ratio) ?? 0) || a.ratio - b.ratio)[0]!;

  const h = Math.min(...frames.map((f) => f.box.maxY - f.box.minY));
  frames.sort((a, b) => (Math.abs(a.box.maxY - b.box.maxY) > h / 2 ? b.box.maxY - a.box.maxY : a.box.minX - b.box.minX));
  const used = new Set<string>();
  return frames.map((f, i) => {
    const { paper, ratio } = pick(f.fits);
    const own = d.texts.filter((t) => t.x >= f.box.minX && t.x <= f.box.maxX && t.y >= f.box.minY && t.y <= f.box.maxY);
    let title = sheetTitle(own) ?? titleBlockName(own, f.box) ?? `Sheet ${i + 1}`;
    if (used.has(title)) title = `${title} (${i + 1})`;
    used.add(title);
    return { box: f.box, paper, ratio, title };
  });
}
