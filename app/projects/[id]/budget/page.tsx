import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { budgetRows, sumRows, type BudgetRow } from "@/lib/budget";
import { dmy, dt, today } from "@/lib/fmt";
import { eur } from "@/lib/controls";
import { CHANGE_AMOUNT } from "@/lib/records";
import { addBudgetLine, addBudgetMod, clearBudget, addCostEntry, deleteBudgetLine, deleteBudgetMod, deleteCostEntry, saveBudgetLine, saveCostEntry, transferBudget } from "@/app/actions/budget";
import { PrintButton } from "@/app/ui/PrintButton";
import { LineToggle } from "@/app/ui/LineToggle";
import { TypeToConfirm } from "@/app/ui/TypeToConfirm";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";
import { Flash, Hidden, sv, type SP } from "@/app/ui/bits";

type Mod = { id: number; line_id: number; code: string; description: string; amount: number; reason: string | null; mod_date: string; transfer_id: number | null; by: string | null };
type Approved = { id: number; co_number: number | null; title: string; amount: number; d: string; code: string; description: string; by: string | null };
type Cost = { id: number; line_id: number; code: string; kind: string; description: string; party: string | null; amount: number; entry_date: string; by: string | null };
type Part = { line_id: number; code: string; description: string; unit: string; qty: number | null; rate: number | null; amount: number; is_group: boolean; level: number };
type Hist = { id: number; at: string; action: string; detail: string | null; by: string | null };
const KINDS = [["subcontractor", "Subcontractors"], ["supplier", "Suppliers"], ["direct", "Direct"]] as const;

export default async function Budget({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit, isAdmin } = await projectPage(id);
  const { t, tag } = await getT();
  const tab = ["mods", "costs", "history"].includes(sv(sp, "tab")) ? sv(sp, "tab") : "budget";
  const base = `/projects/${p.id}/budget`;
  const rows = await budgetRows(p.id);
  const tot = sumRows(rows);
  const [mods, approvedVars, costs, history] = await Promise.all([
    q<Mod>(`SELECT m.id, m.line_id, b.code, b.description, m.amount, m.reason, m.mod_date, m.transfer_id, u.name AS by FROM budget_mods m JOIN budget_lines b ON b.id = m.line_id LEFT JOIN users u ON u.id = m.created_by
            WHERE m.project_id = $1 ORDER BY m.mod_date DESC, m.id DESC`, [p.id]),
    // variations approved in the Variations section: they reach the budget through their budget code
    q<Approved>(`SELECT c.id, c.co_number, c.title, ${CHANGE_AMOUNT} AS amount, COALESCE(c.decided_at, c.updated_at)::date AS d, b.code, b.description, u.name AS by
                 FROM changes c JOIN budget_lines b ON b.id = c.budget_line_id LEFT JOIN users u ON u.id = c.created_by
                 WHERE c.project_id = $1 AND c.status = 'approved' ORDER BY d DESC, c.id DESC`, [p.id]),
    q<Cost>(`SELECT e.id, e.line_id, b.code, e.kind, e.description, e.party, e.amount, e.entry_date, u.name AS by FROM cost_entries e JOIN budget_lines b ON b.id = e.line_id LEFT JOIN users u ON u.id = e.created_by
             WHERE e.project_id = $1 ORDER BY e.entry_date DESC, e.id DESC`, [p.id]),
    tab === "history" ? q<Hist>("SELECT a.id, a.at, a.action, a.detail, u.name AS by FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.project_id = $1 AND a.entity = 'budget' ORDER BY a.at DESC, a.id DESC LIMIT 300", [p.id]) : Promise.resolve([] as Hist[]),
  ]);
  const m = (v: number, bold?: boolean) => <span className={v < 0 ? "neg" : undefined} style={bold ? { fontWeight: 700 } : undefined}>{eur(v, tag)}</span>;
  // the lines each trade is made of (from the Offsider Estimator), shown under the trade when it is opened
  const parts = new Map<number, Part[]>();
  for (const i of await q<Part>("SELECT i.line_id, i.code, i.description, i.unit, i.qty, i.rate, i.amount, i.is_group, i.level FROM budget_items i JOIN budget_lines b ON b.id = i.line_id WHERE b.project_id = $1 ORDER BY i.line_id, i.sort_order, i.id", [p.id])) parts.set(i.line_id, [...(parts.get(i.line_id) ?? []), i]);
  const itemN = new Map([...parts].map(([k, v]) => [k, v.filter((i) => !i.is_group).length]));
  const num2 = (v: number | null) => (v === null ? "" : new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(Number(v)));
  const inboxN = isAdmin ? ((await q<{ n: number }>("SELECT count(*)::int AS n FROM budget_inbox WHERE handled_at IS NULL"))[0]?.n ?? 0) : 0;
  const editing = isAdmin && sv(sp, "edit") ? rows.find((r) => r.id === Number(sv(sp, "edit"))) : undefined;
  const newKind = canEdit ? sv(sp, "new") : "";
  const editingCost = canEdit && sv(sp, "editcost") ? costs.find((c) => c.id === Number(sv(sp, "editcost"))) : undefined;
  const t0 = today();
  const lineOptions = () => rows.map((r) => <option key={r.id} value={r.id}>{r.code} {r.description}</option>);
  const tabs: [string, string, number | null][] = [["budget", t("Budget"), null], ["mods", t("Variations"), mods.length + approvedVars.length], ["costs", t("Costs"), costs.length], ["history", t("Change history"), null]];
  const imported = sv(sp, "imported").split("-").map(Number);

  // few columns on purpose: how the budget was made up is under the line's name, the rest is in the tabs
  const cols: [string, (r: BudgetRow) => number, boolean?][] = [
    ["Original", (r) => r.original], ["Variations", (r) => r.variations], ["Updated Budget", (r) => r.revised, true], ["Subcontractors", (r) => r.subcontractors], ["Suppliers", (r) => r.suppliers], ["Direct", (r) => r.direct],
    ["Total costs", (r) => r.costs, true], ["Remaining", (r) => r.remaining, true],
  ];
  const pct = (v: number | null) => (v === null ? "" : `${Math.round(v * 100)}%`);
  const NCOL = cols.length + 1;

  return (
    <>
      <div className="page-head">
        <h1>{t("Budget")}</h1><span className="muted">{t("What the job is expected to cost, line by line")}</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <PrintButton />
          {isAdmin && tab === "budget" && rows.length > 0 && <Link className="btn ghost" href={`${base}?clear=1`}>{t("Clear the budget")}</Link>}
          {isAdmin && <Link className="btn ghost" href={`${base}/import`}>{t("Import the budget")}</Link>}
          {isAdmin && tab === "budget" && <Link className="btn" href={`${base}?new=line`}>+ {t("Add budget line")}</Link>}
          {canEdit && tab === "mods" && <><Link className="btn ghost" href={`${base}?tab=mods&new=transfer`}>{t("Transfer between lines")}</Link><Link className="btn" href={`${base}?tab=mods&new=mod`}>+ {t("New variation")}</Link></>}
          {canEdit && tab === "costs" && <Link className="btn" href={`${base}?tab=costs&new=cost`}>+ {t("Add cost")}</Link>}
        </div>
      </div>
      <div className="main">
        <Flash sp={sp} />
        {isAdmin && inboxN > 0 && (
          <div className="msg" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span>{inboxN === 1 ? t("The Offsider Estimator has sent a budget.") : t("The Offsider Estimator has sent {n} budgets.", { n: inboxN })}</span>
            <Link className="btn sm" href={`${base}/import`}>{t("Choose the project and import it")}</Link>
          </div>
        )}
        {sv(sp, "cleared") && <div className="msg ok noprint">{t("The budget is cleared. Import it again or add the lines by hand.")}</div>}
        {sv(sp, "imported") && <div className="msg ok noprint">{t("Budget imported: {n} lines added, {m} updated.", { n: imported[0] || 0, m: imported[1] || 0 })}</div>}
        <div className="tabs noprint" style={{ margin: "0 0 12px" }}>
          {tabs.map(([k, label, count]) => <Link key={k} href={k === "budget" ? base : `${base}?tab=${k}`} className={tab === k ? "on" : ""}>{label}{count ? ` (${count})` : ""}</Link>)}
        </div>

        {tab === "budget" && (rows.length === 0 ? (
          <div className="empty">{t("No budget yet.")} {isAdmin && <>{t("Import the original budget from your estimate, or")} <Link href={`${base}/import`}>{t("import it from a spreadsheet")}</Link>, {t("or add the lines by hand.")}</>}</div>
        ) : (
          <>
            <div className="bud">
              <table className="t bt">
                <thead><tr><th className="sticky c1">{t("Budget code")}</th><th className="sticky c2">{t("Description")}</th>{cols.map(([h]) => <th key={h} className="n">{t(h)}</th>)}<th className="n">{t("% spent")}</th></tr></thead>
                {rows.map((r) => (
                  <tbody key={r.id} className="bl">
                    <tr>
                      <td className="sticky c1"><b>{r.code}</b></td>
                      <td className="sticky c2">{r.description}{itemN.has(r.id) && <LineToggle openLabel={t("Show the lines")} closeLabel={t("Hide the lines")} />}{isAdmin && <Link className="muted small noprint" style={{ marginLeft: 8 }} href={`${base}?edit=${r.id}`}>{t("edit")}</Link>}</td>
                      {cols.map(([h, f, strong]) => <td key={h} className="n">{m(f(r), strong)}</td>)}<td className="n">{pct(r.spent)}</td>
                    </tr>
                    {(parts.get(r.id) ?? []).length > 0 && (
                      <tr className="bl-items bl-head">
                        <td className="sticky c1"></td>
                        <td className="sticky c2"></td>
                        <td className="u">{t("Unit")}</td><td className="n">{t("Quantity")}</td><td className="n">{t("Rate")}</td><td className="n">{t("Total")}</td>
                        <td colSpan={NCOL - 4}></td>
                      </tr>
                    )}
                    {(parts.get(r.id) ?? []).map((i, k) => (
                      <tr key={k} className={`bl-items${i.is_group ? " grp" : ""}`}>
                        <td className="sticky c1 muted small">{i.code}</td>
                        <td className="sticky c2 desc" style={{ paddingLeft: i.level ? 30 : 16 }}>{i.description}</td>
                        <td className="u">{!i.is_group && i.unit}</td>
                        <td className="n">{!i.is_group && i.qty !== null && num2(i.qty)}</td>
                        <td className="n">{!i.is_group && i.rate !== null && eur(Number(i.rate), tag)}</td>
                        <td className="n">{m(Number(i.amount))}</td>
                        <td colSpan={NCOL - 4}></td>
                      </tr>
                    ))}
                  </tbody>
                ))}
                <tbody>
                  <tr className="tot"><td className="sticky c1"></td><td className="sticky c2"><b>{t("Grand totals")}</b></td>{cols.map(([h, f]) => <td key={h} className="n">{m(f(tot), true)}</td>)}<td className="n"><b>{pct(tot.spent)}</b></td></tr>
                </tbody>
              </table>
            </div>
            <p className="muted small">{t("Updated budget = original + variations (those entered here and approved changes; pending ones do not count until approved). Remaining = updated budget − total costs. Costs are Subcontractors, Suppliers (materials, equipment) and Direct (our own direct costs). Negative values show in red. All amounts net of IVA.")}</p>
          </>
        ))}

        {tab === "mods" && (mods.length + approvedVars.length === 0 ? <div className="empty">{t("No variations yet. Move money between lines, or add to or take from a line, and say why.")}</div> : (
          <table className="t">
            <thead><tr><th>{t("Date")}</th><th>{t("Budget code")}</th><th>{t("Description")}</th><th className="n">{t("Amount")}</th><th>{t("Reason")}</th><th>{t("By")}</th><th></th></tr></thead>
            <tbody>{[
              ...mods.map((x) => ({ key: `m${x.id}`, date: String(x.mod_date).slice(0, 10), mod: x, co: null as Approved | null })),
              ...approvedVars.map((x) => ({ key: `c${x.id}`, date: String(x.d).slice(0, 10), mod: null as Mod | null, co: x })),
            ].sort((a, b) => b.date.localeCompare(a.date)).map(({ key, mod: x, co }) => co ? (
              <tr key={key}>
                <td>{dmy(co.d)}</td><td><b>{co.code}</b></td>
                <td>{co.description}<Link className="chip" style={{ marginLeft: 6, textDecoration: "none" }} href={`/projects/${p.id}/changes/${co.id}`}>{co.co_number ? `VO #${co.co_number}` : t("Approved")}</Link></td>
                <td className="n">{m(Number(co.amount))}</td><td className="small">{co.title}</td><td className="small">{co.by}</td><td></td>
              </tr>
            ) : x && (
              <tr key={key}>
                <td>{dmy(x.mod_date)}</td><td><b>{x.code}</b></td><td>{x.description}{x.transfer_id && <span className="chip" style={{ marginLeft: 6 }}>{t("transfer")}</span>}</td>
                <td className="n">{m(Number(x.amount))}</td><td className="small">{x.reason}</td><td className="small">{x.by}</td>
                <td className="n">{isAdmin && <form action={deleteBudgetMod}><Hidden values={{ project_id: p.id, id: x.id }} /><ConfirmButton className="link muted small" message={x.transfer_id ? t("Remove this transfer (both lines)?") : t("Remove this variation?")}>{t("remove")}</ConfirmButton></form>}</td>
              </tr>))}</tbody>
          </table>
        ))}

        {tab === "costs" && (costs.length === 0 ? <div className="empty">{t("No costs yet. Add what is committed to subcontractors and suppliers, and direct costs, against the budget lines.")}</div> : (
          <table className="t">
            <thead><tr><th>{t("Date")}</th><th>{t("Type")}</th><th>{t("Budget code")}</th><th>{t("Subcontractor / supplier")}</th><th>{t("Description")}</th><th className="n">{t("Amount")}</th><th></th></tr></thead>
            <tbody>{costs.map((x) => (
              <tr key={x.id}>
                <td>{dmy(x.entry_date)}</td><td className="small">{t(KINDS.find(([k]) => k === x.kind)?.[1] ?? x.kind)}</td><td><b>{x.code}</b></td><td>{x.party}</td><td>{x.description}</td>
                <td className="n">{m(Number(x.amount))}</td>
                <td className="n" style={{ whiteSpace: "nowrap" }}>{canEdit && <Link className="small noprint" style={{ marginRight: 10 }} href={`${base}?tab=costs&editcost=${x.id}`}>{t("edit")}</Link>}{isAdmin && <form action={deleteCostEntry} style={{ display: "inline" }}><Hidden values={{ project_id: p.id, id: x.id }} /><ConfirmButton className="link muted small" message={t("Remove this cost?")}>{t("remove")}</ConfirmButton></form>}</td>
              </tr>))}</tbody>
          </table>
        ))}

        {tab === "history" && (history.length === 0 ? <div className="empty">{t("Nothing yet.")}</div> : (
          <table className="t">
            <thead><tr><th>{t("When")}</th><th>{t("Who")}</th><th>{t("What")}</th><th>{t("Details")}</th></tr></thead>
            <tbody>{history.map((h) => <tr key={h.id}><td className="small">{dt(h.at)}</td><td className="small">{h.by}</td><td>{t(h.action)}</td><td className="small">{h.detail}</td></tr>)}</tbody>
          </table>
        ))}
      </div>

      {isAdmin && (newKind === "line" || editing) && (
        <div className="modal-bg">
          <div className="modal narrow">
            <form action={editing ? saveBudgetLine : addBudgetLine}>
              <Hidden values={{ project_id: p.id, id: editing?.id }} />
              <h2>{editing ? t("Edit budget line") : t("Add budget line")}</h2>
              <div className="fields">
                <label className="f"><span>{t("Budget code")}</span><input name="code" required autoFocus defaultValue={editing?.code} placeholder="03-300" /></label>
                <label className="f wide"><span>{t("Description")}</span><input name="description" required defaultValue={editing?.description} placeholder={t("Concrete & structure")} /></label>
                <label className="f"><span>{t("Original budget (€)")}</span><input name="original_amount" inputMode="decimal" defaultValue={editing?.original ?? ""} /></label>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <button>{t("Save")}</button><Link className="btn ghost" href={base}>{t("Cancel")}</Link>
                {editing && <ConfirmButton className="link muted small" message={t("Delete this budget line with its variations and costs?")} formAction={deleteBudgetLine}>{t("Delete line")}</ConfirmButton>}
              </div>
            </form>
          </div>
        </div>
      )}

      {isAdmin && sv(sp, "clear") && rows.length > 0 && (
        <div className="modal-bg"><div className="modal narrow">
          <form action={clearBudget}>
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("Clear the budget?")}</h2>
            <p>{t("This deletes all {n} budget lines of this project, with their breakup, {m} variations and {c} costs. It cannot be undone.", { n: rows.length, m: mods.length, c: costs.length })}</p>
            <p className="muted small">{t("A backup copy is saved first, in the budget-backups folder of the SiteAgent data.")}</p>
            <TypeToConfirm word={t("DELETE")} prompt={t("To go ahead, type {word}", { word: t("DELETE") })} buttonLabel={t("Delete the whole budget")} />
            <Link className="btn ghost" style={{ marginLeft: 8 }} href={base}>{t("Cancel")}</Link>
          </form>
        </div></div>
      )}

      {canEdit && newKind === "mod" && (
        <div className="modal-bg"><div className="modal narrow">
          <form action={addBudgetMod}>
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("New variation")}</h2>
            <div className="fields">
              <label className="f wide"><span>{t("Budget line")}</span><select name="line_id" required defaultValue="">{<option value="" disabled>{t("Choose a line")}</option>}{lineOptions()}</select></label>
              <label className="f"><span>{t("Amount (€, plus or minus)")}</span><input name="amount" inputMode="decimal" required placeholder="-4 200,00" /></label>
              <label className="f"><span>{t("Date")}</span><input type="date" name="mod_date" defaultValue={t0} /></label>
              <label className="f wide"><span>{t("Reason")}</span><input name="reason" /></label>
            </div>
            <div className="row" style={{ marginTop: 14 }}><button>{t("Save")}</button><Link className="btn ghost" href={`${base}?tab=mods`}>{t("Cancel")}</Link></div>
          </form>
        </div></div>
      )}

      {canEdit && newKind === "transfer" && (
        <div className="modal-bg"><div className="modal narrow">
          <form action={transferBudget}>
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("Transfer between lines")}</h2>
            <div className="fields">
              <label className="f wide"><span>{t("From")}</span><select name="from_id" required defaultValue=""><option value="" disabled>{t("Choose a line")}</option>{lineOptions()}</select></label>
              <label className="f wide"><span>{t("To")}</span><select name="to_id" required defaultValue=""><option value="" disabled>{t("Choose a line")}</option>{lineOptions()}</select></label>
              <label className="f"><span>{t("Amount (€)")}</span><input name="amount" inputMode="decimal" required /></label>
              <label className="f"><span>{t("Date")}</span><input type="date" name="mod_date" defaultValue={t0} /></label>
              <label className="f wide"><span>{t("Reason")}</span><input name="reason" /></label>
            </div>
            <div className="row" style={{ marginTop: 14 }}><button>{t("Transfer")}</button><Link className="btn ghost" href={`${base}?tab=mods`}>{t("Cancel")}</Link></div>
          </form>
        </div></div>
      )}

      {canEdit && (newKind === "cost" || editingCost) && (
        <div className="modal-bg"><div className="modal narrow">
          <form action={editingCost ? saveCostEntry : addCostEntry}>
            <Hidden values={{ project_id: p.id, id: editingCost?.id }} />
            <h2>{editingCost ? t("Edit cost") : t("Add a cost")}</h2>
            <div className="fields">
              <label className="f wide"><span>{t("Budget line")}</span><select name="line_id" required defaultValue={editingCost?.line_id ?? ""}>{<option value="" disabled>{t("Choose a line")}</option>}{lineOptions()}</select></label>
              <label className="f"><span>{t("Type")}</span><select name="kind" defaultValue={editingCost?.kind ?? "subcontractor"}>{KINDS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
              <label className="f"><span>{t("Date")}</span><input type="date" name="entry_date" defaultValue={editingCost ? String(editingCost.entry_date).slice(0, 10) : t0} /></label>
              <label className="f wide"><span>{t("Subcontractor / supplier")}</span><input name="party" defaultValue={editingCost?.party ?? ""} /></label>
              <label className="f wide"><span>{t("Description")}</span><input name="description" required defaultValue={editingCost?.description} placeholder={t("Subcontract, order, invoice...")} /></label>
              <label className="f"><span>{t("Amount (€)")}</span><input name="amount" inputMode="decimal" required defaultValue={editingCost ? Number(editingCost.amount) : ""} /></label>
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>{t("Subcontractors = what is subcontracted. Suppliers = materials and equipment. Direct = our own direct costs. All net of IVA.")}</div>
            <div className="row" style={{ marginTop: 14 }}><button>{t("Save")}</button><Link className="btn ghost" href={`${base}?tab=costs`}>{t("Cancel")}</Link></div>
          </form>
        </div></div>
      )}
    </>
  );
}
