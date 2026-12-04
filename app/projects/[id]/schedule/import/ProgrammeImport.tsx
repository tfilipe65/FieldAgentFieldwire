"use client";
import { useActionState } from "react";
import { readProgramme, type ReadState } from "@/app/actions/programme";
import { importSchedule } from "@/app/actions/schedule";
import { dmy } from "@/lib/fmt";
import { useT } from "@/lib/i18n/client";

/** Step 1: choose the file. Step 2: check what was found, then build the schedule. */
export function ProgrammeImport({ projectId, existing }: { projectId: number; existing: number }) {
  const { t } = useT();
  const [state, read, reading] = useActionState<ReadState, FormData>(readProgramme, undefined);
  const rows = state?.rows ?? [];
  const tasks = rows.filter((r) => !r.summary && !r.milestone).length, marks = rows.filter((r) => r.milestone).length, phases = rows.filter((r) => r.summary).length;
  return (
    <div className="stack">
      <form action={read} className="card stack">
        <input type="hidden" name="project_id" value={projectId} />
        <h2>{t("1. Choose the programme file")}</h2>
        <div className="row">
          <input type="file" name="file" accept=".xlsx,.xlsm,.csv,.txt,.xml" required />
          <button disabled={reading}>{reading ? t("Reading…") : t("Read the file")}</button>
        </div>
        {state?.error && <div className="msg err" style={{ margin: 0 }}>{state.error}</div>}
      </form>

      {rows.length > 0 && (
        <form action={importSchedule} className="card stack">
          <input type="hidden" name="project_id" value={projectId} />
          <input type="hidden" name="filename" value={state?.filename ?? ""} />
          <input type="hidden" name="rows" value={JSON.stringify(rows)} />
          <h2>{t("2. Check what was found")}</h2>
          <div className="muted small">{t("{file}: {tasks} tasks, {marks} milestones, {phases} phases.", { file: state?.filename ?? "", tasks, marks, phases })}</div>
          {state?.warnings?.map((w) => <div key={w} className="msg err" style={{ margin: 0 }}>{w}</div>)}
          <div style={{ maxHeight: 420, overflow: "auto" }}>
            <table className="t">
              <thead><tr><th></th><th>{t("Task")}</th><th>{t("Resource")}</th><th>{t("Start")}</th><th>{t("Finish")}</th><th className="n">%</th><th>{t("Type")}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={r.summary ? { background: "#f6f8fa" } : undefined}>
                    <td>{!r.summary && <input type="checkbox" name="pick" value={i} defaultChecked={!!(r.start || r.end)} />}</td>
                    <td style={{ paddingLeft: 8 + (r.level - 1) * 14 }}>{r.summary ? <b>{r.name}</b> : r.name}</td>
                    <td className="small">{r.resource}</td>
                    <td>{dmy(r.start)}</td>
                    <td>{dmy(r.end)}</td>
                    <td className="n small">{r.percent ?? ""}</td>
                    <td className="small">{r.summary ? t("Phase") : r.milestone ? t("Milestone") : t("Task")}{!r.summary && !r.start && !r.end && <span className="muted"> · {t("no dates")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {existing > 0 && (
            <label className="row" style={{ gap: 6 }}><input type="checkbox" name="replace" /> {t("Replace the schedule that is there now ({n} rows are deleted first)", { n: existing })}</label>
          )}
          <div className="row"><button>{t("Build the schedule from the ticked rows")}</button><span className="muted small">{t("Phases keep their sub-tasks. Tasks without dates are not ticked.")}</span></div>
        </form>
      )}
    </div>
  );
}
