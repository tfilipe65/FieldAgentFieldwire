/** Paper and scale constants the CAD readers need (copied from Offsider Estimator's scale module). */
export const MM_PER_PDF_UNIT = 25.4 / 72;
export type PaperSize = "A0" | "A1" | "A2" | "A3" | "A4";
/** ISO 216 sheet sizes in mm, long edge × short edge. */
export const PAPER_MM: Record<PaperSize, { long: number; short: number }> = {
  A0: { long: 1189, short: 841 },
  A1: { long: 841, short: 594 },
  A2: { long: 594, short: 420 },
  A3: { long: 420, short: 297 },
  A4: { long: 297, short: 210 },
};
export const PRESET_RATIOS = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 200, 250, 500, 1000, 1250, 2000, 2500, 5000] as const;
