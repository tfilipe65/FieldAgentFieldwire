import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { assignable, locations } from "@/lib/queries";
import { tradesOf } from "@/lib/records";
import { dmy, today } from "@/lib/fmt";
import { RFI_STATUSES, optOf } from "@/lib/controls";
import { createRfi } from "@/app/actions/rfis";
import { AutoForm } from "@/app/ui/AutoForm";
import { Avatar, Badge, OptBadge, Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import { RfiFields } from "./RfiFields";

type Row = {
  id: number; number: number; subject: string; status: string; due_date: string | null; ball: string | null; trade: string | null;
  created_at: string; answered_at: string | null; closed_at: string | null; creator: string | null;
};

export default async function Rfis({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { u, p, canEdit } = await projectPage(id);
  const status = sv(sp, "status") || "active", trade = Number(sv(sp, "trade")) || 0, ball = sv(sp, "ball"), search = sv(sp, "q");
  const conds = ["r.project_id = $1"]; const args: unknown[] = [p.id];
  const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (status === "active") conds.push("r.status IN ('draft','open')");
  else if (status !== "all") conds.push(`r.status = ${add(status)}`);
  if (trade) conds.push(`r.trade_id = ${add(trade)}`);
  if (ball === "me") conds.push(`r.ball_in_court = ${add(u.uid)}`);
  if (search) { const x = add(`%${search}%`); conds.push(`(r.subject ILIKE ${x} OR r.question ILIKE ${x} OR ('#' || r.number::text) = ${add(search)})`); }
  const [rows, trades, people, locs] = await Promise.all([
    q<Row>(
      `SELECT r.id, r.number, r.subject, r.status, r.due_date, b.name AS ball, t.name || COALESCE(' · ' || t.company, '') AS trade, r.created_at, r.answered_at, r.closed_at, c.name AS creator
       FROM rfis r LEFT JOIN users b ON b.id = r.ball_in_court LEFT JOIN users c ON c.id = r.created_by LEFT JOIN trades t ON t.id = r.trade_id
       WHERE ${conds.join(" AND ")} ORDER BY r.number DESC`, args),
    tradesOf(p.id), assignable(p.id), locations(p.id)]);
  const base = `/projects/${p.id}/rfis`;
  const t0 = today();
  const late = (r: Row) => !!r.due_date && r.due_date < t0 && (r.status === "open" || r.status === "draft") && !r.answered_at;

  return (
    <>
      <div className="page-head">
        <h1>RFIs</h1><span className="muted">Requests for information · {rows.length} shown</span>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })} style={{ marginLeft: "auto" }}>+ New RFI</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        <AutoForm className="filters">
          <input className="search" type="search" name="q" defaultValue={search} placeholder="Search RFIs or #number" />
          <select name="status" defaultValue={status}>
            <option value="active">Draft and open</option><option value="all">All statuses</option>
            {RFI_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select name="ball" defaultValue={ball}><option value="">Anyone&apos;s court</option><option value="me">Ball in my court</option></select>
          <select name="trade" defaultValue={trade || ""}><option value="">All trades</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
          {(sp.q || sp.status || sp.ball || sp.trade) && <Link className="btn ghost sm" href={base}>Clear</Link>}
        </AutoForm>
        {rows.length === 0 ? <div className="empty">No RFIs here. {canEdit && "Use + New RFI to ask the designer, engineer or client a question and keep the answer on record."}</div> : (
          <table className="t">
            <thead><tr><th>#</th><th>Subject</th><th>Status</th><th>Ball in court</th><th>Trade</th><th>Raised by</th><th>Due</th><th>Answered</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.number}</td>
                  <td><Link href={`${base}/${r.id}`}><b>{r.subject}</b></Link></td>
                  <td><OptBadge list={RFI_STATUSES} k={r.status} /></td>
                  <td>{r.ball && r.status !== "closed" && r.status !== "void" ? <span className="ball"><Avatar name={r.ball} />{r.ball}</span> : <span className="muted">—</span>}</td>
                  <td className="small">{r.trade}</td>
                  <td>{r.creator}</td>
                  <td className={late(r) ? "overdue" : ""}>{dmy(r.due_date)}</td>
                  <td>{r.answered_at ? dmy(r.answered_at.slice(0, 10)) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createRfi} className="modal">
            <Hidden values={{ project_id: p.id }} />
            <h2>New RFI</h2>
            <RfiFields people={people} trades={trades} locs={locs} />
            <div className="row" style={{ marginTop: 14 }}>
              <button name="send" value="1">Create and send</button>
              <button className="ghost">Save as draft</button>
              <Link className="btn ghost" href={href(base, sp, { new: null })}>Cancel</Link>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
