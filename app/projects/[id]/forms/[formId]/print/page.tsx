import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { dt } from "@/lib/fmt";
import { PrintButton } from "@/app/ui/PrintButton";
import type { FieldDef } from "@/lib/seed";
import { getT } from "@/lib/i18n/server";

export default async function FormPrint({ params }: { params: Promise<{ id: string; formId: string }> }) {
  const { id, formId } = await params;
  const { t } = await getT();
  const { p } = await projectPage(id);
  const f = await q1<{ number: number; title: string; template_name: string; fields: FieldDef[]; data: Record<string, string>; status: string; created_at: string; by: string | null }>(
    `SELECT f.number, f.title, f.template_name, f.fields, f.data, f.status, f.created_at, u.name AS by FROM forms f LEFT JOIN users u ON u.id = f.created_by
     WHERE f.id = $1 AND f.project_id = $2`, [Number(formId), p.id]);
  if (!f) notFound();
  return (
    <div className="main">
      <div className="row noprint" style={{ marginBottom: 12 }}>
        <Link href={`/projects/${p.id}/forms/${formId}`} className="btn ghost sm">‹ {t("Back")}</Link><PrintButton />
      </div>
      <div className="report">
        <div className="spread"><h1>{f.template_name}</h1><span className="muted">{f.status === "submitted" ? t("Submitted") : t("Draft")}</span></div>
        <div className="muted" style={{ margin: "4px 0 14px" }}>{p.name} · #{f.number} {f.title} · {dt(f.created_at)} · {f.by}</div>
        <table>
          <tbody>
            {f.fields.map((fld) => fld.type === "section"
              ? <tr key={fld.id}><th colSpan={2} style={{ paddingTop: 14 }}>{fld.label}</th></tr>
              : <tr key={fld.id}><td style={{ width: "34%", fontWeight: 600 }}>{fld.label}</td><td style={{ whiteSpace: "pre-wrap" }}>{fld.type === "checkbox" ? (f.data[fld.id] === "yes" ? t("Yes") : t("No")) : fld.type === "yesno" && f.data[fld.id] ? t(f.data[fld.id]) : f.data[fld.id] || "—"}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
