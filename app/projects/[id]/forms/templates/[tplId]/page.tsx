import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { addTemplateField, deleteTemplate, moveTemplateField, renameTemplate } from "@/app/actions/forms";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { FIELD_TYPES, type FieldDef } from "@/lib/seed";
import { getT } from "@/lib/i18n/server";

export default async function TemplatePage({ params, searchParams }: { params: Promise<{ id: string; tplId: string }>; searchParams: Promise<SP> }) {
  const { id, tplId } = await params;
  const sp = await searchParams;
  const { t: tr } = await getT();
  const { p, isAdmin } = await projectPage(id);
  if (!isAdmin) notFound();
  const t = await q1<{ id: number; name: string; fields: FieldDef[] }>("SELECT id, name, fields FROM form_templates WHERE id = $1 AND project_id = $2", [Number(tplId), p.id]);
  if (!t) notFound();
  const h = { project_id: p.id, id: t.id };
  const typeLabel = (k: string) => FIELD_TYPES.find((x) => x.key === k)?.label ?? k;
  return (
    <>
      <div className="page-head">
        <Link href={`/projects/${p.id}/forms?tab=templates`} className="btn ghost sm">‹ {tr("Templates")}</Link>
        <h1>{tr("Edit template")}</h1>
        <form action={deleteTemplate} style={{ marginLeft: "auto" }}><Hidden values={h} />
          <ConfirmButton className="ghost sm" message={tr("Delete this template? Forms already filled in keep their fields.")}>{tr("Delete template")}</ConfirmButton></form>
      </div>
      <div className="main" style={{ maxWidth: 760 }}>
        <Flash sp={sp} />
        <form action={renameTemplate} className="card row" style={{ marginBottom: 14 }}>
          <Hidden values={h} /><input name="name" defaultValue={t.name} required style={{ flex: 1 }} /><button className="ghost">{tr("Rename")}</button>
        </form>
        <div className="card" style={{ marginBottom: 14 }}>
          <h2>{tr("Fields")}</h2>
          {t.fields.length === 0 && <p className="muted">{tr("No fields yet. Add the first one below.")}</p>}
          {t.fields.map((f, i) => (
            <div key={f.id} className="check">
              <div className="grow"><b>{f.label}</b> <span className="chip">{tr(typeLabel(f.type))}</span>{f.options && <span className="muted small"> {f.options.join(" · ")}</span>}</div>
              {(["up", "down", "remove"] as const).map((act) => (
                <form key={act} action={moveTemplateField}><Hidden values={{ ...h, field: f.id, act }} />
                  <button className="ghost sm" disabled={(act === "up" && i === 0) || (act === "down" && i === t.fields.length - 1)}>{act === "up" ? "↑" : act === "down" ? "↓" : "✕"}</button></form>
              ))}
            </div>
          ))}
        </div>
        <form action={addTemplateField} className="card">
          <Hidden values={h} />
          <h2>{tr("Add a field")}</h2>
          <div className="fields">
            <label className="f"><span>{tr("Label")}</span><input name="label" required /></label>
            <label className="f"><span>{tr("Type")}</span><select name="type" defaultValue="text">{FIELD_TYPES.map((x) => <option key={x.key} value={x.key}>{tr(x.label)}</option>)}</select></label>
            <label className="f wide"><span>{tr("Options (dropdown only, comma separated)")}</span><input name="options" placeholder={tr("Pass, Fail, Re-inspect")} /></label>
          </div>
          <div style={{ marginTop: 12 }}><button>{tr("Add field")}</button></div>
        </form>
      </div>
    </>
  );
}
