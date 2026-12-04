import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { ProgrammeImport } from "./ProgrammeImport";

export default async function ImportProgramme({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { p, canEdit } = await projectPage(id);
  const { t } = await getT();
  const existing = (await q1<{ n: number }>("SELECT count(*)::int AS n FROM schedule_items WHERE project_id = $1", [p.id]))?.n ?? 0;
  return (
    <>
      <div className="page-head">
        <Link href={`/projects/${p.id}/schedule`} className="muted">‹ {t("Schedule")}</Link>
        <h1>{t("Import a programme")}</h1>
      </div>
      <div className="main">
        {!canEdit ? <div className="empty">{t("You can view this project but not change it.")}</div> : (
          <div className="split">
            <ProgrammeImport projectId={p.id} existing={existing} />
            <div className="stack">
              <div className="card">
                <h2>{t("How the schedule is made")}</h2>
                <p className="small" style={{ marginTop: 0 }}>{t("The Gantt chart on the Schedule page is drawn from the tasks in the schedule: their dates, their % complete and the phases they sit under. Import your programme once, then keep it up to date on the Schedule page.")}</p>
                <h3 className="small muted" style={{ margin: "10px 0 4px" }}>{t("Files that work")}</h3>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  <li>{t("Excel (.xlsx) or CSV with one row per task.")}</li>
                  <li>{t("MS Project: File > Save As > XML Format (.xml).")}</li>
                </ul>
                <h3 className="small muted" style={{ margin: "10px 0 4px" }}>{t("Columns it understands")}</h3>
                <div className="small">{t("Task, Start, Finish (or Duration in days), % Complete, Resource, Milestone (yes/no, or a duration of 0). Headings in English or Portuguese. Indented rows, or an Outline level or WBS column, make the rows above them phases.")}</div>
                <p style={{ marginBottom: 0 }}><a className="btn ghost sm" href={`/projects/${p.id}/schedule/import/template`}>{t("Download a template (CSV)")}</a></p>
              </div>
              <div className="card">
                <h2>{t("Not covered yet")}</h2>
                <div className="small">{t("PDF or picture programmes cannot be read. Links between tasks (predecessors) are ignored.")}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
