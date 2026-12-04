import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { BudgetImport } from "./BudgetImport";

export default async function ImportBudget({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { p, canEdit } = await projectPage(id);
  const { t } = await getT();
  return (
    <>
      <div className="page-head">
        <Link href={`/projects/${p.id}/budget`} className="muted">‹ {t("Budget")}</Link>
        <h1>{t("Import the budget")}</h1>
      </div>
      <div className="main">
        {!canEdit ? <div className="empty">{t("You can view this project but not change it.")}</div> : (
          <div className="split">
            <BudgetImport projectId={p.id} />
            <div className="stack">
              <div className="card">
                <h2>{t("Where the original budget comes from")}</h2>
                <p className="small" style={{ marginTop: 0 }}>{t("The original budget is the estimate for the job, one line per budget code. After it is in, the budget changes in three ways: modifications you enter, changes that are approved, and changes that are pending. The costs are entered against the same lines.")}</p>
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
