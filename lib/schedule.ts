// The schedule as a tree: phases with sub-tasks. Client-safe, no database.
export type Item = {
  id: number; parent_id: number | null; sort_order: number; name: string; start_date: string | null; finish_date: string | null;
  percent_complete: number; milestone: boolean; resource: string | null; notes: string | null;
};
export type Node = Item & {
  wbs: string;            // 1, 1.1, 1.2 ... worked out from the order
  level: number;          // 0 = top
  summary: boolean;       // a phase: has sub-tasks
  start: string | null;   // own dates, or for a phase the earliest / latest of what is under it
  finish: string | null;
  pct: number;            // own %, or for a phase the % of what is under it, weighted by duration
};

const DAY = 86400000;
const ms = (d: string) => Date.parse(d + "T00:00:00Z");
export const spanDays = (start: string, finish: string) => Math.round((ms(finish) - ms(start)) / DAY) + 1;

/** Items in display order (each phase followed by its sub-tasks), with numbers and rolled-up dates and progress. */
export function buildTree(items: Item[]): Node[] {
  const ids = new Set(items.map((i) => i.id));
  const kids = new Map<number | null, Item[]>();
  for (const i of items) {
    const k = i.parent_id !== null && ids.has(i.parent_id) && i.parent_id !== i.id ? i.parent_id : null;
    kids.set(k, [...(kids.get(k) ?? []), i]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.sort_order - b.sort_order || (a.start_date ?? "").localeCompare(b.start_date ?? "") || a.id - b.id);
  const out: Node[] = [];
  const seen = new Set<number>();
  const walk = (parent: number | null, prefix: string, level: number): { start: string | null; finish: string | null; weight: number; done: number } => {
    let start: string | null = null, finish: string | null = null, weight = 0, done = 0;
    (kids.get(parent) ?? []).forEach((it, n) => {
      if (seen.has(it.id)) return;
      seen.add(it.id);
      const wbs = prefix ? `${prefix}.${n + 1}` : String(n + 1);
      const node: Node = { ...it, wbs, level, summary: false, start: it.start_date, finish: it.finish_date, pct: it.percent_complete };
      out.push(node);
      const at = out.length - 1;
      if ((kids.get(it.id) ?? []).length) {
        const r = walk(it.id, wbs, level + 1);
        node.summary = true;
        node.start = r.start; node.finish = r.finish;
        node.pct = r.weight ? Math.round(r.done / r.weight) : 0;
        out[at] = node;
      }
      if (node.start && (!start || node.start < start)) start = node.start;
      if (node.finish && (!finish || node.finish > finish)) finish = node.finish;
      if (!node.summary && node.start && node.finish) { const w = spanDays(node.start, node.finish); weight += w; done += w * node.pct; }
      else if (node.summary) { const r = out[at]; if (r.start && r.finish) { const w = spanDays(r.start, r.finish); weight += w; done += w * r.pct; } }
    });
    return { start, finish, weight, done };
  };
  walk(null, "", 0);
  return out;
}
