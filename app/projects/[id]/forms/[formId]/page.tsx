import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { dt } from "@/lib/fmt";
import { deleteForm, reopenForm, saveForm } from "@/app/actions/forms";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import type { FieldDef } from "@/lib/seed";
import { getT } from "@/lib/i18n/server";
import type { TFn } from "@/lib/i18n/core";

type Form = { id: number; number: number; title: string; template_name: string; fields: FieldDef[]; data: Record<string, string>; status: string; task_id: number | null; created_at: string; updated_at: string; by: string | null };

export default async function FormPage({ params, searchParams }: { params: Promise<{ id: string; formId: string }>; searchParams: Promise<SP> }) {
  const { id, formId } = await params;
  const sp = await searchParams;
  const { t: tr } = await getT();
  const { p, canEdit } = await projectPage(id);
  const f = await q1<Form>(
    `SELECT f.id, f.number, f.title, f.template_name, f.fields, f.data, f.status, f.task_id, f.created_at, f.updated_at, u.name AS by
     FROM forms f LEFT JOIN users u ON u.id = f.created_by WHERE f.id = $1 AND f.project_id = $2`, [Number(formId), p.id]);
  if (!f) notFound();
  const tasks = await q<{ id: number; number: number; title: string }>("SELECT id, number, title FROM tasks WHERE project_id = $1 ORDER BY number DESC LIMIT 200", [p.id]);
  const locked = f.status === "submitted" || !canEdit;
  const hidden = <Hidden values={{ project_id: p.id, id: f.id }} />;
  const base = `/projects/${p.id}/forms`;
  return (
    <>
      <div className="page-head">
        <Link href={base} className="btn ghost sm">‹ {tr("Forms")}</Link>
        <h1><span className="muted">#{f.number}</span> {f.title}</h1>
        <span className="chip" style={f.status === "submitted" ? { background: "#dff3e5", color: "#1c7a37" } : undefined}>{f.status === "submitted" ? tr("Submitted") : tr("Draft")}</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <Link className="btn ghost sm" href={`${base}/${f.id}/print`}>{tr("Print / PDF")}</Link>
          {canEdit && f.status === "submitted" && <form action={reopenForm}>{hidden}<button className="ghost sm">{tr("Re-open")}</button></form>}
          {canEdit && <form action={deleteForm}>{hidden}<ConfirmButton className="ghost sm" message={tr("Delete this form?")}>{tr("Delete")}</ConfirmButton></form>}
        </div>
      </div>
      <div className="main" style={{ maxWidth: 760 }}>
        <Flash sp={sp} />
        <form action={saveForm} className="card">
          {hidden}
          <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className="fields" style={{ marginBottom: 6 }}>
              <label className="f wide"><span>{tr("Title")}</span><input name="title" defaultValue={f.title} required /></label>
              <label className="f wide"><span>{tr("Linked task")}</span>
                <select name="task_id" defaultValue={f.task_id ?? ""}><option value="">{tr("None")}</option>{tasks.map((t) => <option key={t.id} value={t.id}>#{t.number} {t.title}</option>)}</select></label>
            </div>
            {f.fields.map((fld) => <Field key={fld.id} fld={fld} value={f.data[fld.id] ?? ""} tr={tr} />)}
            {!locked && (
              <div className="row" style={{ marginTop: 16 }}>
                <button>{tr("Save draft")}</button>
                <button name="submit" value="1" style={{ background: "var(--ok)", borderColor: "var(--ok)" }}>{tr("Submit form")}</button>
              </div>
            )}
          </fieldset>
        </form>
        <p className="muted small">{tr("{template} · created {created} by {by} · updated {updated}", { template: f.template_name, created: dt(f.created_at), by: f.by ?? "?", updated: dt(f.updated_at) })}</p>
      </div>
    </>
  );
}

function Field({ fld, value, tr }: { fld: FieldDef; value: string; tr: TFn }) {
  const name = `f_${fld.id}`;
  if (fld.type === "section") return <div className="formsec">{fld.label}</div>;
  return (
    <div className="formfield">
      <b>{fld.label}</b>
      {fld.type === "text" && <input name={name} defaultValue={value} />}
      {fld.type === "longtext" && <textarea name={name} rows={3} defaultValue={value} />}
      {fld.type === "number" && <input name={name} type="number" step="any" defaultValue={value} style={{ width: 180 }} />}
      {fld.type === "date" && <input name={name} type="date" defaultValue={value} style={{ width: 180 }} />}
      {fld.type === "checkbox" && <label className="row" style={{ gap: 6 }}><input type="checkbox" name={name} defaultChecked={value === "yes"} /> {tr("Yes")}</label>}
      {fld.type === "dropdown" && <select name={name} defaultValue={value} style={{ width: 260 }}><option value="">—</option>{(fld.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>}
      {fld.type === "yesno" && (
        <div className="yn">{["Pass", "Fail", "N/A"].map((o) => <label key={o}><input type="radio" name={name} value={o} defaultChecked={value === o} />{tr(o)}</label>)}</div>
      )}
    </div>
  );
}
