import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { BudgetImport } from "./BudgetImport";
import { q } from "@/lib/db";
import { dt } from "@/lib/fmt";
import { Hidden, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { discardBudgetInbox } from "@/app/actions/budget";

type Wait = { id: number; job_no: string | null; job_name: string | null; rows: { code: string; description: string; amount: number; items?: unknown[] }[]; received_at: string };

export default async function ImportBudget({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, isAdmin: canEdit } = await projectPage(id);
  const { t } = await getT();
  const waiting = canEdit ? await q<Wait>("SELECT id, job_no, job_name, rows, received_at FROM budget_inbox WHERE handled_at IS NULL ORDER BY received_at DESC LIMIT 10") : [];
  const itemsIn = (w: Wait) => w.rows.reduce((n, r) => n + (r.items?.filter((i) => !(i as { group?: boolean }).group).length ?? 0), 0);
  const pick = waiting.find((w) => String(w.id) === sv(sp, "inbox"));
  const have = new Set((await q<{ code: string }>("SELECT lower(code) AS code FROM budget_lines WHERE project_id = $1", [p.id])).map((r) => r.code));
  const initial = pick ? { inbox: pick.id, filename: `Offsider: ${[pick.job_no, pick.job_name].filter(Boolean).join(" ")}`, rows: pick.rows.map((r) => ({ code: r.code, description: r.description, amount: r.amount, exists: have.has(r.code.toLowerCase()) })) } : undefined;
  return (
    <>
      <div className="page-head">
        <Link href={`/projects/${p.id}/budget`} className="muted">‹ {t("Budget")}</Link>
        <h1>{t("Import the budget")}</h1>
      </div>
      <div className="main">
        {!canEdit ? <div className="empty">{t("Only a project admin can change the budget.")}</div> : (
          <div className="split">
            <div className="stack">
              {waiting.length > 0 && (
                <div className="card stack">
                  <h2>{t("Sent by the Offsider Estimator")}</h2>
                  {waiting.map((w) => (
                    <div key={w.id} className="spread">
                      <span><b>{[w.job_no, w.job_name].filter(Boolean).join(" ") || t("Estimate")}</b> <span className="muted small">· {t("{n} lines", { n: w.rows.length })}{itemsIn(w) > 0 && <> · {itemsIn(w) === 1 ? t("1 breakup item") : t("{n} breakup items", { n: itemsIn(w) })}</>} · {dt(w.received_at)}</span></span>
                      <span className="row">
                        <Link className={`btn sm${pick?.id === w.id ? "" : " ghost"}`} href={`/projects/${p.id}/budget/import?inbox=${w.id}`}>{t("Use this budget")}</Link>
                        <form action={discardBudgetInbox}><Hidden values={{ project_id: p.id, inbox: w.id }} /><ConfirmButton className="link muted small" message={t("Delete this budget from the waiting list? Nothing in the project is changed.")}>{t("Delete")}</ConfirmButton></form>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <BudgetImport projectId={p.id} initial={initial} />
            </div>
            <div className="stack">
              <div className="card">
                <h2>{t("Where the original budget comes from")}</h2>
                <p className="small" style={{ marginTop: 0 }}>{t("The original budget is the estimate for the job, one line per budget code. After it is in, the budget changes in three ways: variations you enter, changes that are approved, and changes that are pending. The costs are entered against the same lines.")}</p>
                <h3 className="small muted" style={{ margin: "10px 0 4px" }}>{t("Files that work")}</h3>
                <div className="small">{t("Excel (.xlsx) or CSV with the columns Code, Description and Amount (net of IVA). Headings in English or Portuguese.")}</div>
                <p style={{ marginBottom: 0 }}><a className="btn ghost sm" href={`/projects/${p.id}/budget/import/template`}>{t("Download a template (CSV)")}</a></p>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
