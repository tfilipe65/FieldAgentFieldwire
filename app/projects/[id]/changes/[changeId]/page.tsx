import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { recordFiles, recordNotes, tradesOf } from "@/lib/records";
import { dmy } from "@/lib/fmt";
import { CHANGE_REASONS, CHANGE_STATUSES, SCOPES, eur, optOf } from "@/lib/controls";
import { addChangeLine, deleteChange, deleteChangeLine, saveChange, setChangeStatus } from "@/app/actions/changes";
import { Attachments, Thread } from "@/app/ui/Record";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Badge, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";
import { ChangeFields } from "../ChangeFields";

type Change = {
  id: number; number: number; title: string; description: string | null; reason: string; scope: string; status: string; trade_id: number | null; rfi_id: number | null;
  rom: number | null; schedule_days: number | null; co_number: number | null; due_date: string | null; decided_at: string | null; creator: string | null;
};
type Line = { id: number; description: string; qty: number; unit: string | null; unit_cost: number };

export default async function ChangePage({ params, searchParams }: { params: Promise<{ id: string; changeId: string }>; searchParams: Promise<SP> }) {
  const { id, changeId } = await params;
  const sp = await searchParams;
  const { u, p, canEdit, isAdmin } = await projectPage(id);
  const cid = Number(changeId);
  const c = Number.isInteger(cid) ? await q1<Change>(
    "SELECT c.*, u.name AS creator FROM changes c LEFT JOIN users u ON u.id = c.created_by WHERE c.id = $1 AND c.project_id = $2", [cid, p.id]) : null;
  if (!c) notFound();
  const [lines, notes, files, trades, rfis] = await Promise.all([
    q<Line>("SELECT id, description, qty, unit, unit_cost FROM change_lines WHERE change_id = $1 ORDER BY id", [c.id]),
    recordNotes("change", c.id), recordFiles("change", c.id), tradesOf(p.id),
    q<{ id: number; number: number; subject: string }>("SELECT id, number, subject FROM rfis WHERE project_id = $1 AND status <> 'void' ORDER BY number DESC", [p.id])]);
  const base = `/projects/${p.id}/changes`, here = `${base}/${c.id}`;
  const locked = c.status === "approved";
  const lineTotal = lines.reduce((a, l) => a + l.qty * l.unit_cost, 0);
  const amount = lines.length ? lineTotal : c.rom ?? 0;
  const reason = CHANGE_REASONS.find(([k]) => k === c.reason)?.[1] ?? c.reason;
  const scope = SCOPES.find(([k]) => k === c.scope)?.[1] ?? c.scope;
  const trade = trades.find((t) => t.id === c.trade_id)?.label;
  const rfi = rfis.find((r) => r.id === c.rfi_id);

  const go = (to: string, label: string, cls = "ghost") => (
    <form action={setChangeStatus}><Hidden values={{ project_id: p.id, id: c.id, status: to }} /><button className={cls}>{label}</button></form>
  );
  return (
    <>
      <div className="page-head">
        <Link href={locked ? `${base}?tab=orders` : base} className="muted">‹ Changes</Link>
        <h1><span className="muted">{c.co_number ? `CO ${c.co_number} · ` : ""}CE {c.number}</span> {c.title}</h1>
        <OptBadge list={CHANGE_STATUSES} k={c.status} />
        {canEdit && (
          <div className="row" style={{ marginLeft: "auto" }}>
            {c.status === "draft" && go("pending", "Submit for approval", "")}
            {c.status === "pending" && isAdmin && <>{go("approved", "Approve as change order", "")}{go("rejected", "Reject")}</>}
            {c.status === "pending" && !isAdmin && <span className="muted small">Waiting for a project admin to approve</span>}
            {(c.status === "approved" || c.status === "rejected" || c.status === "void") && go("draft", "Reopen as draft")}
            {c.status !== "void" && c.status !== "approved" && go("void", "Void")}
          </div>
        )}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            <div className="card">
              <h2>Details</h2>
              {canEdit && !locked ? (
                <form action={saveChange}>
                  <Hidden values={{ project_id: p.id, id: c.id }} />
                  <ChangeFields v={c} trades={trades} rfis={rfis} />
                  <div className="row" style={{ marginTop: 12 }}><button>Save changes</button></div>
                </form>
              ) : (
                <div className="stack">
                  {locked && <div className="muted small">This change order is approved and locked. Reopen it as a draft to edit.</div>}
                  <div style={{ whiteSpace: "pre-wrap" }}>{c.description || <span className="muted">No description.</span>}</div>
                  <dl className="kv">
                    <dt>Reason</dt><dd>{reason}</dd><dt>Scope</dt><dd>{scope}</dd><dt>Trade</dt><dd>{trade ?? "—"}</dd>
                    <dt>From RFI</dt><dd>{rfi ? <Link href={`/projects/${p.id}/rfis/${rfi.id}`}>RFI {rfi.number} {rfi.subject}</Link> : "—"}</dd>
                    <dt>Schedule impact</dt><dd>{c.schedule_days != null ? `${c.schedule_days} days` : "—"}</dd>
                  </dl>
                </div>
              )}
            </div>

            <div className="card">
              <div className="spread"><h2>Line items</h2><b style={{ fontSize: 18 }} className={amount < 0 ? "neg" : ""}>{eur(amount)}</b></div>
              {lines.length === 0 && <div className="muted" style={{ marginBottom: 8 }}>No line items{c.rom != null ? `, so the rough estimate of ${eur(c.rom)} is used` : ""}. Add lines to price the change properly. Use a negative unit cost for a credit.</div>}
              {lines.length > 0 && (
                <table className="t" style={{ marginBottom: 12 }}>
                  <thead><tr><th>Description</th><th className="n">Qty</th><th>Unit</th><th className="n">Unit cost</th><th className="n">Total</th><th></th></tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.id}>
                        <td>{l.description}</td><td className="n">{l.qty}</td><td>{l.unit}</td><td className="n">{eur(l.unit_cost)}</td>
                        <td className={`n ${l.qty * l.unit_cost < 0 ? "neg" : ""}`}>{eur(l.qty * l.unit_cost)}</td>
                        <td className="n">{canEdit && !locked && <form action={deleteChangeLine}><Hidden values={{ project_id: p.id, id: c.id, line: l.id }} /><button className="link muted small">remove</button></form>}</td>
                      </tr>
                    ))}
                    <tr><td colSpan={4} style={{ textAlign: "right" }}><b>Total</b></td><td className="n"><b>{eur(lineTotal)}</b></td><td /></tr>
                  </tbody>
                </table>
              )}
              {canEdit && !locked && (
                <form action={addChangeLine} className="row" style={{ alignItems: "flex-end" }}>
                  <Hidden values={{ project_id: p.id, id: c.id }} />
                  <label className="f grow" style={{ minWidth: 200 }}><span>Description</span><input name="description" required /></label>
                  <label className="f" style={{ width: 80 }}><span>Qty</span><input name="qty" inputMode="decimal" defaultValue="1" /></label>
                  <label className="f" style={{ width: 80 }}><span>Unit</span><input name="unit" placeholder="m²" /></label>
                  <label className="f" style={{ width: 110 }}><span>Unit cost (€)</span><input name="unit_cost" inputMode="decimal" /></label>
                  <button className="ghost">Add line</button>
                </form>
              )}
            </div>

            <div className="card"><h2>History and comments</h2>
              <Thread projectId={p.id} type="change" recordId={c.id} notes={notes} back={here} uid={u.uid} isAdmin={isAdmin} /></div>
          </div>
          <div className="stack">
            {canEdit && (
              <div className="card">
                <h2>Status</h2>
                <form action={setChangeStatus} className="stack">
                  <Hidden values={{ project_id: p.id, id: c.id }} />
                  <select name="status" defaultValue={c.status} aria-label="Status">
                    {CHANGE_STATUSES.map((o) => <option key={o.key} value={o.key} disabled={!isAdmin && (o.key === "approved" || o.key === "rejected")}>{o.label}{!isAdmin && (o.key === "approved" || o.key === "rejected") ? " (project admin only)" : ""}</option>)}
                  </select>
                  <input name="body" placeholder="Reason or comment (optional)" />
                  <div><button className="ghost">Update status</button></div>
                  <div className="muted small">Approving makes it a numbered change order and locks it; reopen it as a draft to edit.</div>
                </form>
              </div>
            )}
            <div className="card">
              <h2>At a glance</h2>
              <dl className="kv">
                <dt>Amount</dt><dd><b>{eur(amount)}</b></dd>
                <dt>Schedule</dt><dd>{c.schedule_days != null ? `${c.schedule_days} days` : "—"}</dd>
                <dt>Decision due</dt><dd>{dmy(c.due_date) || "—"}</dd>
                {c.decided_at && <><dt>Decided</dt><dd>{dmy(c.decided_at.slice(0, 10))}</dd></>}
                <dt>Raised by</dt><dd>{c.creator ?? "—"}</dd>
              </dl>
            </div>
            <div className="card"><h2>Attachments</h2><Attachments projectId={p.id} type="change" recordId={c.id} files={files} back={here} canEdit={canEdit} /></div>
            {canEdit && (
              <form action={deleteChange}><Hidden values={{ project_id: p.id, id: c.id }} />
                <ConfirmButton className="link muted small" message="Delete this change and its attachments for good?">Delete this change</ConfirmButton></form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
