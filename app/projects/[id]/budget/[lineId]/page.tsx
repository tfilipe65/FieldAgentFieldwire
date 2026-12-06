import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { eur } from "@/lib/controls";
import { getT } from "@/lib/i18n/server";

type Item = { id: number; code: string; description: string; unit: string; qty: number | null; rate: number | null; amount: number; is_group: boolean; level: number };

// What a budget line is made of: the estimate lines the Offsider Estimator's section total came from.
export default async function BudgetBreakup({ params }: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await params;
  const { p, isAdmin: canEdit } = await projectPage(id);
  const { t, tag } = await getT();
  const line = await q1<{ id: number; code: string; description: string; original_amount: number }>("SELECT id, code, description, original_amount FROM budget_lines WHERE id = $1 AND project_id = $2", [Number(lineId), p.id]);
  if (!line) notFound();
  const items = await q<Item>("SELECT id, code, description, unit, qty, rate, amount, is_group, level FROM budget_items WHERE line_id = $1 ORDER BY sort_order, id", [line.id]);
  const num = (v: number | null) => (v === null ? "" : new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(Number(v)));
  // group headings carry the total of the sub-items under them, so only the other lines are added up
  const sum = items.filter((i) => !i.is_group).reduce((s, i) => s + Number(i.amount), 0);
  const original = Number(line.original_amount);
  const differs = items.length > 0 && Math.abs(sum - original) >= 0.005;
  return (
    <>
      <div className="page-head">
        <Link href={`/projects/${p.id}/budget`} className="muted">‹ {t("Budget")}</Link>
        <h1>{line.code} {line.description}</h1>
        <span className="muted">{t("What this budget line is made of")}</span>
        {canEdit && <Link className="btn ghost sm" style={{ marginLeft: "auto" }} href={`/projects/${p.id}/budget?edit=${line.id}`}>{t("Edit budget line")}</Link>}
      </div>
      <div className="main">
        {items.length === 0 ? (
          <div className="empty">{t("No individual lines for this budget line yet. It was added by hand or imported without them. Send the budget again from the Offsider Estimator (or import its Excel file) and choose Use this budget: the lines are added to this one, and its original budget is updated.")}</div>
        ) : (
          <>
            <table className="t">
              <thead><tr><th>{t("Item")}</th><th>{t("Description")}</th><th>{t("Unit")}</th><th className="n">{t("Quantity")}</th><th className="n">{t("Rate")}</th><th className="n">{t("Amount")}</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} style={i.is_group ? { fontWeight: 600, background: "var(--bg2, #f6f4ef)" } : undefined}>
                    <td className="small">{i.code}</td>
                    <td style={{ paddingLeft: i.level ? 28 : undefined }}>{i.description}</td>
                    <td className="small">{i.unit}</td>
                    <td className="n">{num(i.qty)}</td>
                    <td className="n">{i.rate === null ? "" : eur(Number(i.rate), tag)}</td>
                    <td className="n">{eur(Number(i.amount), tag)}</td>
                  </tr>
                ))}
                <tr className="tot"><td></td><td><b>{t("Original budget")}</b></td><td></td><td></td><td></td><td className="n"><b>{eur(original, tag)}</b></td></tr>
              </tbody>
            </table>
            {differs && <div className="msg" style={{ marginTop: 10 }}>{t("The lines above add up to {sum}, not to the original budget. The budget line was changed after it was imported.", { sum: eur(sum, tag) })}</div>}
            <p className="muted small">{t("Cost before the Estimator's markups, net of IVA. A bold heading shows the total of the lines under it.")}</p>
          </>
        )}
      </div>
    </>
  );
}
