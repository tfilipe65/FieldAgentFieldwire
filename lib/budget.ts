import "server-only";
import { q } from "./db";
import { CHANGE_AMOUNT } from "./records";

export type BudgetRow = {
  id: number; code: string; description: string; original: number;
  changes: number;      // variations entered + approved changes: one figure
  pending: number;      // changes not approved yet (not in the budget)
  revised: number;      // original + changes: the budget
  subcontractors: number; suppliers: number; direct: number;
  costs: number;        // the three together
  remaining: number;    // budget - costs
  spent: number | null; // costs as a share of the budget
};

const num = (v: unknown) => Number(v ?? 0) || 0;

/** The budget by line: the original, the changes to it, the costs against it, and what follows from them. */
export async function budgetRows(projectId: number): Promise<BudgetRow[]> {
  const rows = await q<Record<string, unknown>>(
    `SELECT b.id, b.code, b.description, b.original_amount AS original, b.sort_order,
       COALESCE((SELECT SUM(m.amount) FROM budget_mods m WHERE m.line_id = b.id), 0) AS mods,
       COALESCE((SELECT SUM(${CHANGE_AMOUNT}) FROM changes c WHERE c.budget_line_id = b.id AND c.status = 'approved'), 0) AS approved,
       COALESCE((SELECT SUM(${CHANGE_AMOUNT}) FROM changes c WHERE c.budget_line_id = b.id AND c.status = 'pending'), 0) AS pending,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'subcontractor'), 0) AS subcontractors,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'supplier'), 0) AS suppliers,
       COALESCE((SELECT SUM(e.amount) FROM cost_entries e WHERE e.line_id = b.id AND e.kind = 'direct'), 0) AS direct
     FROM budget_lines b WHERE b.project_id = $1 ORDER BY b.code, b.sort_order, b.id`, [projectId]);
  // codes in number order (1, 2, 10, 4.1 …), not text order (1, 10, 2): the database sorts them as text
  const byCode = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  rows.sort((a, b) => byCode.compare(String(a.code), String(b.code)) || num(a.sort_order) - num(b.sort_order) || num(a.id) - num(b.id));
  return rows.map((r) => {
    const original = num(r.original), changes = num(r.mods) + num(r.approved);
    const subcontractors = num(r.subcontractors), suppliers = num(r.suppliers), direct = num(r.direct);
    const revised = original + changes, costs = subcontractors + suppliers + direct;
    return {
      id: Number(r.id), code: String(r.code), description: String(r.description), original, changes, pending: num(r.pending), revised,
      subcontractors, suppliers, direct, costs, remaining: revised - costs, spent: revised > 0 ? costs / revised : null,
    };
  });
}

export const sumRows = (rows: BudgetRow[]): BudgetRow => {
  const t = { id: 0, code: "", description: "", original: 0, changes: 0, pending: 0, revised: 0, subcontractors: 0, suppliers: 0, direct: 0, costs: 0, remaining: 0, spent: null as number | null };
  for (const r of rows) for (const k of ["original", "changes", "pending", "revised", "subcontractors", "suppliers", "direct", "costs", "remaining"] as const) t[k] += r[k];
  t.spent = t.revised > 0 ? t.costs / t.revised : null;
  return t;
};
