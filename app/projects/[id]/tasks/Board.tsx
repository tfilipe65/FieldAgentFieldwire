"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { STATUSES } from "@/lib/status";
import { moveTaskStatus } from "@/app/actions/board";
import { useT } from "@/lib/i18n/client";

export type BoardTask = {
  id: number; number: number; title: string; status: string; category: string | null; category_color: string | null;
  assignee: string | null; end_date: string | null; overdue: boolean; pinned: boolean; checks: number; checks_done: number;
};

export function Board({ projectId, tasks, canEdit }: { projectId: number; tasks: BoardTask[]; canEdit: boolean }) {
  const { t: tr } = useT();
  const [items, setItems] = useState(tasks);
  const [over, setOver] = useState<string | null>(null);
  const [, start] = useTransition();
  function drop(status: string, e: React.DragEvent) {
    e.preventDefault();
    setOver(null);
    const id = Number(e.dataTransfer.getData("text/task"));
    if (!id || !canEdit) return;
    setItems((cur) => cur.map((t) => (t.id === id ? { ...t, status } : t)));
    start(() => { moveTaskStatus(projectId, id, status); });
  }
  return (
    <div className="board">
      {STATUSES.map((s) => {
        const list = items.filter((t) => t.status === s.key);
        return (
          <div key={s.key} className="col" style={over === s.key ? { outline: `2px dashed ${s.color}` } : undefined}
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(s.key); } }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(s.key, e)}>
            <h3><i style={{ width: 10, height: 10, borderRadius: "50%", background: s.color, display: "inline-block" }} />{tr(s.label)}<span className="muted">{list.length}</span></h3>
            {list.map((t) => (
              <Link key={t.id} href={`/projects/${projectId}/tasks/${t.id}`} className="tcard" style={{ "--c": s.color } as React.CSSProperties}
                draggable={canEdit} onDragStart={(e) => e.dataTransfer.setData("text/task", String(t.id))}>
                <div><span className="muted small">#{t.number}</span> <b>{t.title}</b></div>
                <div className="meta">
                  {t.category && <span className="chip cat" style={{ background: t.category_color ?? undefined }}>{tr(t.category)}</span>}
                  {t.assignee && <span className="chip">{t.assignee}</span>}
                  {t.end_date && <span className={`small ${t.overdue ? "overdue" : "muted"}`}>{t.end_date.slice(8, 10)}/{t.end_date.slice(5, 7)}</span>}
                  {t.checks > 0 && <span className="small muted">✓ {t.checks_done}/{t.checks}</span>}
                  {t.pinned && <span className="small muted" title={tr("Pinned on a plan")}>📍</span>}
                </div>
              </Link>
            ))}
            {list.length === 0 && <div className="muted small" style={{ padding: 8 }}>{tr("Nothing here")}</div>}
          </div>
        );
      })}
    </div>
  );
}
