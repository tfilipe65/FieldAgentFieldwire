import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { CHANGE_AMOUNT, tradesOf } from "@/lib/records";
import { dmy } from "@/lib/fmt";
import { CHANGE_REASONS, CHANGE_STATUSES, SCOPES, eur, optOf } from "@/lib/controls";
import { createChange } from "@/app/actions/changes";
import { AutoForm } from "@/app/ui/AutoForm";
import { Badge, OptBadge, Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import { ChangeFields } from "./ChangeFields";

type Row = {
  id: number; number: number; title: string; status: string; reason: string; scope: string; co_number: number | null; amount: number; schedule_days: number | null;
  due_date: string | null; trade: string | null; decided_at: string | null;
};

export default async function Changes({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const tab = sv(sp, "tab") === "orders" ? "orders" : "events";
  const trade = Number(sv(sp, "trade")) || 0, search = sv(sp, "q"), status = sv(sp, "status");
  // on the events tab the status filter can show any status, approved ones included; "all" shows every event
  const conds = ["c.project_id = $1", tab === "orders" ? "c.status = 'approved'" : status ? "TRUE" : "c.status <> 'approved'"]; const args: unknown[] = [p.id];
  const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (tab === "events" && status === "all") conds.push("TRUE");
  else if (tab === "events" && CHANGE_STATUSES.some((s) => s.key === status)) conds.push(`c.status = ${add(status)}`);
  else if (tab === "events") conds.push("c.status IN ('draft','pending')");
  if (trade) conds.push(`c.trade_id = ${add(trade)}`);
  if (search) { const x = add(`%${search}%`); conds.push(`(c.title ILIKE ${x} OR c.description ILIKE ${x})`); }
  const [rows, trades, totals, rfis] = await Promise.all([
    q<Row>(
      `SELECT c.id, c.number, c.title, c.status, c.reason, c.scope, c.co_number, ${CHANGE_AMOUNT} AS amount, c.schedule_days, c.due_date, c.decided_at, t.name || COALESCE(' · ' || t.company, '') AS trade
       FROM changes c LEFT JOIN trades t ON t.id = c.trade_id WHERE ${conds.join(" AND ")} ORDER BY ${tab === "orders" ? "c.co_number DESC" : "c.number DESC"}`, args),
    tradesOf(p.id),
    q<{ status: string; n: number; amount: number; days: number }>(
      `SELECT c.status, count(*)::int AS n, COALESCE(SUM(${CHANGE_AMOUNT}),0) AS amount, COALESCE(SUM(c.schedule_days),0)::int AS days FROM changes c WHERE c.project_id = $1 GROUP BY c.status`, [p.id]),
    q<{ id: number; number: number; subject: string }>("SELECT id, number, subject FROM rfis WHERE project_id = $1 AND status <> 'void' ORDER BY number DESC", [p.id])]);
  const tot = (k: string) => totals.find((t) => t.status === k) ?? { n: 0, amount: 0, days: 0 };
  const base = `/projects/${p.id}/changes`;
  const reason = (k: string) => CHANGE_REASONS.find(([x]) => x === k)?.[1] ?? k;
  const scope = (k: string) => SCOPES.find(([x]) => x === k)?.[1] ?? k;
  const shown = rows.reduce((a, r) => a + r.amount, 0);

  return (
    <>
      <div className="page-head">
        <h1>Changes</h1>
        <div className="tabs">
          <Link href={base} className={tab === "events" ? "on" : ""}>Change events</Link>
          <Link href={`${base}?tab=orders`} className={tab === "orders" ? "on" : ""}>Change orders</Link>
        </div>
        {canEdit && <Link className="btn" href={href(base, sp, { new: "1" })}>+ New change event</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        <div className="sum">
          <Link href={`${base}?tab=orders`} style={{ color: "inherit", textDecoration: "none" }}><span className="muted small">Approved change orders</span><b>{eur(tot("approved").amount)}</b><span className="muted small">{tot("approved").n} orders · {tot("approved").days} days</span></Link>
          <Link href={`${base}?status=pending`} style={{ color: "inherit", textDecoration: "none" }}><span className="muted small">Pending approval</span><b>{eur(tot("pending").amount)}</b><span className="muted small">{tot("pending").n} events</span></Link>
          <Link href={`${base}?status=draft`} style={{ color: "inherit", textDecoration: "none" }}><span className="muted small">Drafts</span><b>{eur(tot("draft").amount)}</b><span className="muted small">{tot("draft").n} events</span></Link>
          <Link href={`${base}?status=rejected`} style={{ color: "inherit", textDecoration: "none" }}><span className="muted small">Rejected</span><b>{eur(tot("rejected").amount)}</b><span className="muted small">{tot("rejected").n} events</span></Link>
        </div>
        <AutoForm className="filters">
          <input type="hidden" name="tab" value={tab} />
          <input className="search" type="search" name="q" defaultValue={search} placeholder="Search changes" />
          {tab === "events" && (
            <select name="status" defaultValue={status}>
              <option value="">Needs action (draft and pending)</option>
              {["pending", "approved", "rejected", "draft", "void"].map((k) => <option key={k} value={k}>{optOf(CHANGE_STATUSES, k).label}</option>)}
              <option value="all">All statuses</option>
            </select>
          )}
          <select name="trade" defaultValue={trade || ""}><option value="">All trades</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
          {(sp.q || sp.status || sp.trade) && <Link className="btn ghost sm" href={href(base, {}, { tab })}>Clear</Link>}
        </AutoForm>
        {rows.length === 0 ? (
          <div className="empty">{tab === "orders" ? "No approved change orders yet. Approve a change event and it becomes a numbered change order." : "No change events here. Raise one when something may change the price or the programme."}</div>
        ) : (
          <table className="t">
            <thead><tr>{tab === "orders" && <th>CO</th>}<th>CE</th><th>Title</th><th>Status</th><th>Reason</th><th>Scope</th><th>Trade</th><th className="n">Amount</th><th className="n">Days</th><th>{tab === "orders" ? "Approved" : "Decision due"}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {tab === "orders" && <td><b>CO {r.co_number}</b></td>}
                  <td className="muted">{r.number}</td>
                  <td><Link href={`${base}/${r.id}`}><b>{r.title}</b></Link></td>
                  <td><OptBadge list={CHANGE_STATUSES} k={r.status} /></td>
                  <td className="small">{reason(r.reason)}</td>
                  <td className="small">{scope(r.scope)}</td>
                  <td className="small">{r.trade}</td>
                  <td className={`n ${r.amount < 0 ? "neg" : ""}`}>{eur(r.amount)}</td>
                  <td className="n">{r.schedule_days ?? ""}</td>
                  <td>{tab === "orders" ? dmy(r.decided_at?.slice(0, 10)) : dmy(r.due_date)}</td>
                </tr>
              ))}
              <tr><td colSpan={tab === "orders" ? 7 : 6} style={{ textAlign: "right" }}><b>Total</b></td><td /><td className="n"><b>{eur(shown)}</b></td><td colSpan={2} /></tr>
            </tbody>
          </table>
        )}
      </div>

      {canEdit && sp.new === "1" && (
        <div className="modal-bg">
          <form action={createChange} className="modal">
            <Hidden values={{ project_id: p.id }} />
            <h2>New change event</h2>
            <ChangeFields trades={trades} rfis={rfis} />
            <div className="row" style={{ marginTop: 14 }}><button>Create change event</button><Link className="btn ghost" href={href(base, sp, { new: null })}>Cancel</Link></div>
          </form>
        </div>
      )}
    </>
  );
}
