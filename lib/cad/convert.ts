import { PDFDocument } from "pdf-lib";
import { guessUnitMm, unitMm } from "./dxf";
import { readDxfLayouts } from "./layouts";
import { modelFrames } from "./frames";
import { cadToPdf, suggestRatio } from "./toPdf";
import { dwfxToPdf } from "./dwfx";
import { dwgToDxf } from "./oda";

/**
 * Drawings from CAD programs turned into a PDF the plan viewer can show (the readers are Offsider Estimator's).
 *  - DWFX: every sheet becomes a page at its true paper size.
 *  - DXF / DWG (a DWG is first turned into DXF by the ODA File Converter): the paper layouts someone laid out, one page
 *    each; else the A-size frames drawn side by side in the model, one page each; else the whole model on one page.
 * Nothing is asked: units come from the drawing, the scale from its text size (it is only for looking at).
 */

export const CAD_FILE = /\.(dwg|dxf|dwfx)$/i;

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function appendPage(doc: PDFDocument, bytes: Uint8Array) {
  const [pg] = await doc.copyPages(await PDFDocument.load(bytes), [0]);
  doc.addPage(pg!);
}

async function dxfToPdf(text: string, title: string): Promise<{ pdf: Uint8Array; pages: number }> {
  const all = readDxfLayouts(text);
  const model = all.model;
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer("SiteAgent");
  const modelLayers = new Set(model.layers.map((l) => l.name));
  const visible = new Set(model.layers.filter((l) => !l.hidden).map((l) => l.name));

  // A layout counts when it shows a fair part of the drawing; one that came out as little more than its frame (the viewport
  // didn't bring the model in) would give an empty page, so the model itself is printed instead.
  const modelPaths = model.paths.length;
  const sheets = all.layouts.filter((l) => l.viewports > 0 && l.sheet && (l.drawing.paths.length >= 200 || l.drawing.paths.length * 20 >= modelPaths));
  if (sheets.length) {
    for (const l of sheets) {
      // The model's layers, plus the layout's own (title block, frame).
      const show = new Set([...visible, ...l.drawing.layers.filter((x) => !modelLayers.has(x.name) && !x.hidden).map((x) => x.name)]);
      const out = await cadToPdf(l.drawing, { unitMm: l.paperUnitMm, ratio: 1, layers: show, colour: true, title: l.name, extents: l.drawing.extents ?? undefined });
      await appendPage(doc, out.bytes);
    }
    return { pdf: await doc.save(), pages: sheets.length };
  }

  if (!model.extents) throw new Error("There is nothing in the drawing.");
  const units = guessUnitMm(model) ?? unitMm(model.insUnits) ?? 1000;
  const frames = modelFrames(model, units);
  if (frames.length) {
    for (const f of frames) {
      const out = await cadToPdf(model, { unitMm: units, ratio: f.ratio, layers: visible, colour: true, title: f.title, extents: f.box });
      await appendPage(doc, out.bytes);
    }
    return { pdf: await doc.save(), pages: frames.length };
  }

  const box = model.mainExtents ?? undefined;
  const out = await cadToPdf(model, { unitMm: units, ratio: suggestRatio(model, units, model.mainExtents), layers: visible, colour: true, title, extents: box });
  return { pdf: out.bytes, pages: 1 };
}

/**
 * The PDF for a DWG, DXF or DWFX file, made in this process (busy for seconds on a big drawing: the app uses run.ts, which
 * does it in a process of its own). Throws NO_CONVERTER for a DWG when the ODA converter isn't installed.
 */
export async function convertCadHere(bytes: Buffer, fileName: string): Promise<{ pdf: Uint8Array; pages: number }> {
  const title = fileName.replace(/\.[^.]+$/, "");
  if (/\.dwfx$/i.test(fileName)) {
    const r = await dwfxToPdf(new Uint8Array(bytes), undefined, title);
    if (!r.sheets.length) throw new Error("There are no sheets in this DWFX file.");
    return { pdf: r.pdf, pages: r.sheets.length };
  }
  const dxf = /\.dwg$/i.test(fileName) ? await dwgToDxf(bytes, fileName) : bytes;
  return dxfToPdf(decode(dxf), title);
}
