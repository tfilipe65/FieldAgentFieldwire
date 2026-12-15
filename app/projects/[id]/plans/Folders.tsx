"use client";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

/**
 * Folders of the plans list that open and close. Each folder is a <tbody> of one table: a header row you click, then
 * the sheet rows. What is closed is remembered in this browser, per project.
 */
const key = (projectId: number) => `siteagent.plans.closed.${projectId}`;
const read = (projectId: number): number[] => {
  try { return JSON.parse(localStorage.getItem(key(projectId)) ?? "[]") as number[]; } catch { return []; }
};

export function FolderBody({ projectId, folderId, name, count, cols, extra, children }: {
  projectId: number; folderId: number; name: string; count: number; cols: number; extra?: React.ReactNode; children: React.ReactNode;
}) {
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    setClosed(read(projectId).includes(folderId));
    const onAll = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: number; open: boolean }>).detail;
      if (d.projectId === projectId) setClosed(!d.open);
    };
    window.addEventListener("plans-fold", onAll);
    return () => window.removeEventListener("plans-fold", onAll);
  }, [projectId, folderId]);

  const toggle = () => {
    const next = !closed;
    setClosed(next);
    try {
      const set = new Set(read(projectId));
      if (next) set.add(folderId); else set.delete(folderId);
      localStorage.setItem(key(projectId), JSON.stringify([...set]));
    } catch {}
  };

  return (
    <tbody>
      <tr className="folder-row">
        <td colSpan={cols - 1}>
          <button type="button" className="fold" aria-expanded={!closed} onClick={toggle}>
            <span className="caret">{closed ? "▸" : "▾"}</span> 📁 <b>{name}</b> <span className="muted">{count}</span>
          </button>
        </td>
        <td className="n">{extra}</td>
      </tr>
      {!closed && children}
    </tbody>
  );
}

/** "Expand all / Collapse all" for every folder of the project. */
export function FoldAll({ projectId, ids }: { projectId: number; ids: number[] }) {
  const { t } = useT();
  const all = (open: boolean) => {
    try { localStorage.setItem(key(projectId), JSON.stringify(open ? [] : ids)); } catch {}
    window.dispatchEvent(new CustomEvent("plans-fold", { detail: { projectId, open } }));
  };
  return (
    <div className="row" style={{ gap: 6 }}>
      <button type="button" className="ghost sm" onClick={() => all(true)}>{t("Expand all")}</button>
      <button type="button" className="ghost sm" onClick={() => all(false)}>{t("Collapse all")}</button>
    </div>
  );
}
