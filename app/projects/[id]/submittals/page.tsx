import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { assignable } from "@/lib/queries";
import { tradesOf } from "@/lib/records";
import { dmy, today } from "@/lib/fmt";
import { SUBMITTAL_DONE, SUBMITTAL_KINDS, SUBMITTAL_STATUSES, optOf } from "@/lib/controls";
import { createSubmittal } from "@/app/actions/submittals";
import { getT } from "@/lib/i18n/server";
import { AutoForm } from "@/app/ui/AutoForm";
import { Avatar, Badge, OptBadge, Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import { SubmittalFields } from "./SubmittalFields";

type Row = {
  id: number; number: number; title: string; spec_section: string | null; kind: string; status: string; revision: number; due_date: string | null;
  required_on_site: string | null; ball: string | null; trade: string | null;
};

export default async function Submittals({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { u, p, canEdit } = await projectPage(id);
  const { t } = await getT();
  const status = sv(sp, "status") || "active", trade = Number(sv(sp, "trade")) || 0, ball = sv(sp, "ball"), search = sv(sp, "q");
  const conds = ["s.project_id = $1"]; const args: unknown[] = [p.id];
  const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (status === "active") conds.push(`s.status NOT IN (${SUBMITTAL_DONE.map((x) => `'${x}'`).join(",")})`);
  else if (status !== "all") conds.push(`s.status = ${add(status)}`);
  if (trade) conds.push(`s.trade_id = ${add(trade)}`);
  if (ball === "me") conds.push(`s.ball_in_court = ${add(u.uid)}`);
  if (search) { const x = add(`%${search}%`); conds.push(`(s.title ILIKE ${x} OR s.spec_section ILIKE ${x} OR ('#' || s.number::text) = ${add(search)})`); }
  const [rows, trades, people] = await Promise.all([
    q<Row>(
      `SELECT s.id, s.number, s.title, s.spec_section, s.kind, s.status, s.revision, s.due_date, s.required_on_site, b.name AS ball, t.name || COALESCE(' · ' || t.company, '') AS trade
       FROM submittals s LEFT JOIN users b ON b.id = s.ball_in_court LEFT JOIN trades t ON t.id = s.trade_id
       WHERE ${conds.join(" AND ")} ORDER BY s.spec_section NULLS LAST, s.number`, args),
    tradesOf(p.id), assignable(p.id)]);
  const base = `/projects/${p.id}/submittals`;
  const t0 = today();
  const kindLabel = (k: string) => t(SUBMITTAL_KINDS.find(([x]) => x === k)?.[1] ?? k);
  const live = (r: Row) => !SUBMITTAL_DONE.includes(r.status);

  return (
    <>
      <div className="page-head">
        <h1>{t("Submittals")}</h1><span className="muted">{t("{n} shown", { n: rows.length })}</span>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })} style={{ marginLeft: "auto" }}>{t("+ New submittal")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        <AutoForm className="filters">
          <input className="search" type="search" name="q" defaultValue={search} placeholder={t("Search title, spec section or #number")} />
          <select name="status" defaultValue={status}>
            <option value="active">{t("Still in progress")}</option><option value="all">{t("All statuses")}</option>
            {SUBMITTAL_STATUSES.map((s) => <option key={s.key} value={s.key}>{t(s.label)}</option>)}
          </select>
          <select name="ball" defaultValue={ball}><option value="">{t("Anyone's court")}</option><option value="me">{t("Ball in my court")}</option></select>
          <select name="trade" defaultValue={trade || ""}><option value="">{t("All trades")}</option>{trades.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          {(sp.q || sp.status || sp.ball || sp.trade) && <Link className="btn ghost sm" href={base}>{t("Clear")}</Link>}
        </AutoForm>
        {rows.length === 0 ? <div className="empty">{t("No submittals here.")} {canEdit && t("Track shop drawings, product data and samples through review, from submission to approval.")}</div> : (
          <table className="t">
            <thead><tr><th>#</th><th>{t("Spec")}</th><th>{t("Title")}</th><th>{t("Type")}</th><th>{t("Rev")}</th><th>{t("Status")}</th><th>{t("Ball in court")}</th><th>{t("Trade")}</th><th>{t("Review due")}</th><th>{t("Needed on site")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.number}</td>
                  <td>{r.spec_section}</td>
                  <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link></td>
                  <td className="small">{kindLabel(r.kind)}</td>
                  <td>{r.revision}</td>
                  <td><OptBadge list={SUBMITTAL_STATUSES} k={r.status} /></td>
                  <td>{r.ball && live(r) ? <span className="ball"><Avatar name={r.ball} />{r.ball}</span> : <span className="muted">—</span>}</td>
                  <td className="small">{r.trade}</td>
                  <td className={live(r) && !!r.due_date && r.due_date < t0 ? "overdue" : ""}>{dmy(r.due_date)}</td>
                  <td>{dmy(r.required_on_site)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createSubmittal} className="modal">
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("New submittal")}</h2>
            <SubmittalFields people={people} trades={trades} />
            <div className="row" style={{ marginTop: 14 }}><button>{t("Create submittal")}</button><Link className="btn ghost" href={href(base, sp, { new: null })}>{t("Cancel")}</Link></div>
          </form>
        </div>
      )}
    </>
  );
}
