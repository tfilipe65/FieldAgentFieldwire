"use client";
import { useActionState } from "react";
import { importBudget, readBudgetFile, type BudgetReadState } from "@/app/actions/budget";
import { useT } from "@/lib/i18n/client";

/** Step 1: choose the file. Step 2: check the lines, then add or update them. */
export function BudgetImport({ projectId, initial }: { projectId: number; initial?: { inbox: number; filename: string; rows: NonNullable<BudgetReadState>["rows"] } }) {
  const { t, tag } = useT();
  const [state, read, reading] = useActionState<BudgetReadState, FormData>(readBudgetFile, undefined);
  const shown = state?.rows ? state : initial;
  const rows = shown?.rows ?? [];
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const money = (n: number) => n.toLocaleString(tag, { style: "currency", currency: "EUR" });
  return (
    <div className="stack">
      <form action={read} className="card stack">
        <input type="hidden" name="project_id" value={projectId} />
        <h2>{t("1. Choose the budget file")}</h2>
        <div className="row">
          <input type="file" name="file" accept=".xlsx,.xlsm,.csv,.txt" required />
          <button disabled={reading}>{reading ? t("Reading…") : t("Read the file")}</button>
        </div>
        {state?.error && <div className="msg err" style={{ margin: 0 }}>{state.error}</div>}
      </form>
      {rows.length > 0 && (
        <form action={importBudget} className="card stack">
          <input type="hidden" name="project_id" value={projectId} />
          <input type="hidden" name="filename" value={shown?.filename ?? ""} />
          <input type="hidden" name="rows" value={JSON.stringify(rows)} />
          {(state?.rows ? state.inbox : initial?.inbox) && <input type="hidden" name="inbox" value={state?.rows ? state.inbox : initial?.inbox} />}
          <h2>{t("2. Check the lines")}</h2>
          <div className="muted small">{t("{file}: {n} lines, {total} in all.", { file: shown?.filename ?? "", n: rows.length, total: money(total) })}</div>
          <div style={{ maxHeight: 420, overflow: "auto" }}>
            <table className="t">
              <thead><tr><th></th><th>{t("Budget code")}</th><th>{t("Description")}</th><th className="n">{t("Original budget (€)")}</th><th></th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td><input type="checkbox" name="pick" value={i} defaultChecked /></td>
                    <td><b>{r.code}</b></td><td>{r.description}</td><td className="n">{money(r.amount)}</td>
                    <td className="small muted">{r.exists ? t("replaces the line with this code") : t("new line")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row"><button>{t("Add the ticked lines to the budget")}</button><span className="muted small">{t("A line with a code that is already there gets the new original budget; its modifications and costs stay.")}</span></div>
        </form>
      )}
    </div>
  );
}
