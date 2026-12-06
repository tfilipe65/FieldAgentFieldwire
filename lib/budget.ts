import "server-only";
import { q } from "./db";
import { CHANGE_AMOUNT } from "./records";

export type BudgetRow = {
  id: number; code: string; description: string; original: number; manual_ftc: number | null;
  mods: number; approved: number; pending: number; committed: number; direct: number; pendingCost: number;
  // worked out
  revised: number; projectedBudget: number; projectedCosts: number; ftc: number; estimate: number; overUnder: number;
};

const num = (v: unknown) => Number(v ?? 0) || 0;

/** The budget by line: the original, the changes to it, the costs against it, and what follows from them. */
export async function budgetRows(projectId: number): Promise<BudgetRow[]> {
  const rows = await q<Record<string, unknown>>(
    `SELECT b.id, b.code, b.description, b.original_amount AS original, b.manual_ftc, b.sort_order,
       COALESCE((SELECT SUM(m.amount) FROM budget_mods m WHERE m.line_id = b.id), 0) AS mods,
       COALESCE((SELECT SUM(${CHANGE_AMOUNT}) FROM changes c WHERE c.budget_line_id = b.id AND c.status = 'approved'), 0) AS approved,
       COALESCE((SELECT SUM(${CHANGE_AMOUNT}) FROM changes c WHERE c.budget_line_id = b.id AND c.status = 'pending'), 0) AS pending,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'committed'), 0) AS committed,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'direct'), 0) AS direct,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'pending'), 0) AS pending_cost
     FROM budget_lines b WHERE b.project_id = $1 ORDER BY b.code, b.sort_order, b.id`, [projectId]);
  // codes in number order (1, 2, 10, 4.1 …), not text order (1, 10, 2): the database sorts them as text
  const byCode = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  rows.sort((a, b) => byCode.compare(String(a.code), String(b.code)) || num(a.sort_order) - num(b.sort_order) || num(a.id) - num(b.id));
  return rows.map((r) => {
    const original = num(r.original), mods = num(r.mods), approved = num(r.approved), pending = num(r.pending);
    const committed = num(r.committed), direct = num(r.direct), pendingCost = num(r.pending_cost);
    const revised = original + mods + approved;
    const projectedBudget = revised + pending;
    const projectedCosts = committed + direct + pendingCost;
    const manual = r.manual_ftc === null || r.manual_ftc === undefined ? null : num(r.manual_ftc);
    const ftc = manual ?? Math.max(0, projectedBudget - projectedCosts);
    const estimate = projectedCosts + ftc;
    return {
      id: Number(r.id), code: String(r.code), description: String(r.description), original, manual_ftc: manual, mods, approved, pending, committed, direct, pendingCost,
      revised, projectedBudget, projectedCosts, ftc, estimate, overUnder: projectedBudget - estimate,
    };
  });
}

export const sumRows = (rows: BudgetRow[]) => {
  const t = { original: 0, mods: 0, approved: 0, revised: 0, pending: 0, projectedBudget: 0, committed: 0, direct: 0, pendingCost: 0, projectedCosts: 0, ftc: 0, estimate: 0, overUnder: 0 };
  for (const r of rows) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += r[k];
  return t;
};
