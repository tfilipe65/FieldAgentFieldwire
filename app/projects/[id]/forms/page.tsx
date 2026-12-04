import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy } from "@/lib/fmt";
import { createForm, createTemplate } from "@/app/actions/forms";
import { Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import type { FieldDef } from "@/lib/seed";
import { getT } from "@/lib/i18n/server";

export default async function Forms({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { t: tr } = await getT();
  const { p, canEdit, isAdmin } = await projectPage(id);
  const tab = sv(sp, "tab") === "templates" ? "templates" : "forms";
  const base = `/projects/${p.id}/forms`;
  const templates = await q<{ id: number; name: string; fields: FieldDef[] }>("SELECT id, name, fields FROM form_templates WHERE project_id = $1 ORDER BY name", [p.id]);
  const type = Number(sv(sp, "type")) || 0;
  const forms = await q<{ id: number; number: number; title: string; template_name: string; status: string; updated_at: string; by: string | null; task_number: number | null }>(
    `SELECT f.id, f.number, f.title, f.template_name, f.status, f.updated_at, u.name AS by, t.number AS task_number FROM forms f
     LEFT JOIN users u ON u.id = f.created_by LEFT JOIN tasks t ON t.id = f.task_id
     WHERE f.project_id = $1 ${type ? "AND f.template_id = $2" : ""} ORDER BY f.updated_at DESC`, type ? [p.id, type] : [p.id]);
  const tasks = sv(sp, "new") === "1"
    ? await q<{ id: number; number: number; title: string }>("SELECT id, number, title FROM tasks WHERE project_id = $1 AND status IN ('p1','p2','p3') ORDER BY number DESC LIMIT 100", [p.id]) : [];
  return (
    <>
      <div className="page-head">
        <h1>{tr("Forms")}</h1>
        <div className="tabs">
          <Link href={base} className={tab === "forms" ? "on" : ""}>{tr("Forms")}</Link>
          <Link href={`${base}?tab=templates`} className={tab === "templates" ? "on" : ""}>{tr("Templates")}</Link>
        </div>
        {canEdit && tab === "forms" && <Link className="btn" href={href(base, sp, { new: "1" })}>{tr("+ New form")}</Link>}
        {isAdmin && tab === "templates" && <Link className="btn" href={`${base}?tab=templates&newtpl=1`}>{tr("+ New template")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        {tab === "forms" && (
          <>
            <div className="pillnav" style={{ marginBottom: 12 }}>
              <Link href={href(base, sp, { type: null })} className={type ? "" : "on"}>{tr("All types")}</Link>
              {templates.map((t) => <Link key={t.id} href={href(base, sp, { type: String(t.id) })} className={type === t.id ? "on" : ""}>{t.name}</Link>)}
            </div>
            {forms.length === 0 ? <div className="empty">{tr("No forms yet. Use + New form for a daily report, inspection request, RFI, safety audit or timesheet.")}</div> : (
              <table className="t">
                <thead><tr><th>#</th><th>{tr("Form")}</th><th>{tr("Type")}</th><th>{tr("Status")}</th><th>{tr("Task")}</th><th>{tr("By")}</th><th>{tr("Updated")}</th></tr></thead>
                <tbody>
                  {forms.map((f) => (
                    <tr key={f.id}>
                      <td className="muted">{f.number}</td>
                      <td><Link href={`${base}/${f.id}`}><b>{f.title}</b></Link></td>
                      <td>{f.template_name}</td>
                      <td><span className="chip" style={f.status === "submitted" ? { background: "#dff3e5", color: "#1c7a37" } : undefined}>{f.status === "submitted" ? tr("Submitted") : tr("Draft")}</span></td>
                      <td>{f.task_number ? `#${f.task_number}` : ""}</td><td>{f.by}</td><td>{dmy(f.updated_at.slice(0, 10))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
        {tab === "templates" && (
          <table className="t">
            <thead><tr><th>{tr("Template")}</th><th className="n">{tr("Fields")}</th><th></th></tr></thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.id}><td><b>{t.name}</b></td><td className="n">{t.fields.filter((f) => f.type !== "section").length}</td>
                  <td className="n">{isAdmin ? <Link className="btn ghost sm" href={`${base}/templates/${t.id}`}>{tr("Edit")}</Link> : <span className="muted small">{tr("Admin only")}</span>}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canEdit && tab === "forms" && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createForm} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>{tr("New form")}</h2>
            <div className="stack">
              <label className="f"><span>{tr("Form type")}</span>
                <select name="template_id" required defaultValue={type || ""}><option value="" disabled>{tr("Choose…")}</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label className="f"><span>{tr("Title (optional)")}</span><input name="title" /></label>
              <label className="f"><span>{tr("Linked task (optional)")}</span>
                <select name="task_id" defaultValue=""><option value="">{tr("None")}</option>{tasks.map((t) => <option key={t.id} value={t.id}>#{t.number} {t.title}</option>)}</select></label>
              <div className="row"><button>{tr("Create form")}</button><Link className="btn ghost" href={href(base, sp, { new: null })}>{tr("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
      {isAdmin && sp.newtpl === "1" && (
        <div className="modal-bg">
          <form action={createTemplate} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>{tr("New template")}</h2>
            <div className="stack">
              <label className="f"><span>{tr("Template name")}</span><input name="name" required autoFocus placeholder={tr("Concrete pour checklist")} /></label>
              <div className="row"><button>{tr("Create")}</button><Link className="btn ghost" href={`${base}?tab=templates`}>{tr("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
