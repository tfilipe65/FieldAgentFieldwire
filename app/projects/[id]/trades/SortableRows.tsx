"use client";
import { Children, cloneElement, useState, useTransition, type DragEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { reorderTrades } from "@/app/actions/trades";

/**
 * The table body of the Trades page with drag-and-drop ordering.
 * Every row is a server-rendered <tr data-row="id"> that holds a handle <span data-grip="id" draggable>.
 * Dragging the handle moves the whole row; the new order is saved when you let go.
 * Phones cannot drag, so each row also has up/down buttons <button data-move="-1|1" data-for="id">.
 * Working and inactive trades stay in their own group (the page lists working ones first).
 * `ids` are the trade ids in the order the rows are given.
 */
export function SortableRows({ projectId, ids, children }: { projectId: number; ids: number[]; children: ReactNode }) {
  const [order, setOrder] = useState(ids);
  const [drag, setDrag] = useState<number | null>(null);
  const [mark, setMark] = useState<{ id: number; after: boolean } | null>(null);
  const [, start] = useTransition();

  type RowEl = ReactElement<{ className?: string; "data-active"?: boolean }>;
  const rows = Children.toArray(children) as RowEl[];
  const byId = new Map<number, RowEl>(ids.map((id, i) => [id, rows[i]]));
  const sameGroup = (a: number, b: number) => !!byId.get(a)?.props["data-active"] === !!byId.get(b)?.props["data-active"];

  function commit(next: number[]) {
    if (next.join() === order.join()) return;
    setOrder(next);
    start(() => { reorderTrades(projectId, next); });
  }

  function onClick(e: MouseEvent<HTMLTableSectionElement>) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-move]");
    if (!btn) return;
    const id = Number(btn.dataset.for);
    const i = order.indexOf(id);
    const j = i + Number(btn.dataset.move);
    if (i < 0 || j < 0 || j >= order.length || !sameGroup(id, order[j])) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  }

  function rowOf(e: DragEvent): { id: number; tr: HTMLElement } | null {
    const tr = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    return tr ? { id: Number(tr.dataset.row), tr } : null;
  }

  function onDragStart(e: DragEvent<HTMLTableSectionElement>) {
    const grip = (e.target as HTMLElement).closest<HTMLElement>("[data-grip]");
    if (!grip) return;
    const id = Number(grip.dataset.grip);
    const tr = grip.closest("tr");
    e.dataTransfer.setData("text/trade", String(id));
    e.dataTransfer.effectAllowed = "move";
    if (tr) e.dataTransfer.setDragImage(tr, 16, 16);
    setDrag(id);
  }

  /** Which row the pointer is over, and whether it is in that row's lower half. */
  function spot(e: DragEvent): { id: number; after: boolean } | null {
    const hit = rowOf(e);
    if (!hit) return null;
    const box = hit.tr.getBoundingClientRect();
    return { id: hit.id, after: e.clientY > box.top + box.height / 2 };
  }

  function onDragOver(e: DragEvent<HTMLTableSectionElement>) {
    if (drag === null) return;
    const at = spot(e);
    if (!at) return;
    e.preventDefault();
    setMark(at);
  }

  function end() { setDrag(null); setMark(null); }

  function onDrop(e: DragEvent<HTMLTableSectionElement>) {
    e.preventDefault();
    const moved = drag;
    const to = spot(e) ?? mark;
    end();
    if (moved === null || !to || to.id === moved || !sameGroup(moved, to.id)) return;
    const next = order.filter((x) => x !== moved);
    const at = next.indexOf(to.id) + (to.after ? 1 : 0);
    next.splice(at, 0, moved);
    commit(next);
  }

  return (
    <tbody onClick={onClick} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onDragEnd={end}>
      {order.map((id) => {
        const el = byId.get(id);
        if (!el) return null;
        const cls = [el.props.className, drag === id && "dragging", mark?.id === id && drag !== id && (mark.after ? "drop-after" : "drop-before")].filter(Boolean).join(" ");
        return cloneElement(el, { className: cls || undefined });
      })}
    </tbody>
  );
}
