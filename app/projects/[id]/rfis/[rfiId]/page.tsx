import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignable, locations } from "@/lib/queries";
import { recordFiles, recordNotes, tradesOf, CHANGE_AMOUNT } from "@/lib/records";
import { dmy, dt, today } from "@/lib/fmt";
import { IMPACT, RFI_STATUSES, eur, optOf } from "@/lib/controls";
import { deleteRfi, respondRfi, saveRfi, setRfiStatus } from "@/app/actions/rfis";
import { Attachments, Thread } from "@/app/ui/Record";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Avatar, Badge, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";
import { RfiFields } from "../RfiFields";

type Rfi = {
  id: number; number: number; subject: string; question: string | null; status: string; ball_in_court: number | null; trade_id: number | null; spec_section: string | null;
  drawing_ref: string | null; location_id: number | null; due_date: string | null; cost_impact: string; cost_amount: number | null; schedule_impact: string; schedule_days: number | null;
  answered_at: string | null; closed_at: string | null; created_at: string; creator: string | null; ball: string | null;
};

export default async function RfiPage({ params, searchParams }: { params: Promise<{ id: string; rfiId: string }>; searchParams: Promise<SP> }) {
  const { id, rfiId } = await params;
  const sp = await searchParams;
  const { u, p, canEdit, isAdmin } = await projectPage(id);
  const rid = Number(rfiId);
  const r = Number.isInteger(rid) ? await q1<Rfi>(
    `SELECT r.*, c.name AS creator, b.name AS ball FROM rfis r LEFT JOIN users c ON c.id = r.created_by LEFT JOIN users b ON b.id = r.ball_in_court
     WHERE r.id = $1 AND r.project_id = $2`, [rid, p.id]) : null;
  if (!r) notFound();
  const [notes, files, trades, people, locs, changes] = await Promise.all([
    recordNotes("rfi", r.id), recordFiles("rfi", r.id), tradesOf(p.id), assignable(p.id), locations(p.id),
    q<{ id: number; number: number; title: string; status: string; amount: number }>(`SELECT c.id, c.number, c.title, c.status, ${CHANGE_AMOUNT} AS amount FROM changes c WHERE c.rfi_id = $1 ORDER BY c.number`, [r.id])]);
  const base = `/projects/${p.id}/rfis`, here = `${base}/${r.id}`;
  const official = notes.filter((n) => n.kind === "official").at(-1);
  const closedLike = r.status === "closed" || r.status === "void";
  const late = !!r.due_date && r.due_date < today() && r.status === "open" && !r.answered_at;
  const loc = locs.find((l) => l.id === r.location_id)?.path;
  const trade = trades.find((t) => t.id === r.trade_id)?.label;

  const statusBtn = (to: string, label: string, cls = "ghost") => (
    <form action={setRfiStatus}><Hidden values={{ project_id: p.id, id: r.id, status: to }} /><button className={cls}>{label}</button></form>
  );
  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ RFIs</Link>
        <h1><span className="muted">RFI {r.number}</span> {r.subject}</h1>
        <OptBadge list={RFI_STATUSES} k={r.status} />
        {late && <span className="overdue">Overdue</span>}
        {canEdit && (
          <div className="row" style={{ marginLeft: "auto" }}>
            {r.status === "draft" && statusBtn("open", "Send RFI", "")}
            {r.status === "open" && statusBtn("closed", "Close RFI", "")}
            {(r.status === "closed" || r.status === "void") && statusBtn("open", "Reopen")}
            {r.status !== "void" && statusBtn("void", "Void")}
          </div>
        )}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            {official && (
              <div className="card" style={{ borderColor: "#b3dcc0", background: "#f2fbf4" }}>
                <h2 style={{ color: "#1c7a37" }}>Official answer</h2>
                <div style={{ whiteSpace: "pre-wrap" }}>{official.body}</div>
                <div className="muted small" style={{ marginTop: 6 }}>{official.by} · {dt(official.created_at)}</div>
              </div>
            )}
            <div className="card">
              <h2>Question</h2>
              {canEdit ? (
                <form action={saveRfi}>
                  <Hidden values={{ project_id: p.id, id: r.id }} />
                  <RfiFields v={r} people={people} trades={trades} locs={locs} />
                  <div className="row" style={{ marginTop: 12 }}><button>Save changes</button></div>
                </form>
              ) : (
                <div className="stack">
                  <div style={{ whiteSpace: "pre-wrap" }}>{r.question || <span className="muted">No question text.</span>}</div>
                  <dl className="kv">
                    <dt>Ball in court</dt><dd>{r.ball ?? "—"}</dd><dt>Due</dt><dd>{dmy(r.due_date) || "—"}</dd><dt>Trade</dt><dd>{trade ?? "—"}</dd><dt>Location</dt><dd>{loc ?? "—"}</dd>
                    <dt>Spec section</dt><dd>{r.spec_section ?? "—"}</dd><dt>Drawing</dt><dd>{r.drawing_ref ?? "—"}</dd>
                    <dt>Cost impact</dt><dd>{optOf(IMPACT, r.cost_impact).label}{r.cost_amount != null && ` · ${eur(r.cost_amount)}`}</dd>
                    <dt>Schedule impact</dt><dd>{optOf(IMPACT, r.schedule_impact).label}{r.schedule_days != null && ` · ${r.schedule_days} days`}</dd>
                  </dl>
                </div>
              )}
            </div>
            <div className="card">
              <h2>Responses</h2>
              {r.status !== "draft" && (
                <form action={respondRfi} className="stack" style={{ marginBottom: 14 }}>
                  <Hidden values={{ project_id: p.id, id: r.id }} />
                  <textarea name="body" rows={3} placeholder="Reply, or write the official answer" required />
                  <div className="row">
                    <button>Post response</button>
                    {canEdit && <button name="official" value="1" className="ghost" title="Marks the RFI as answered and hands the ball back to whoever raised it">Post as official answer</button>}
                  </div>
                </form>
              )}
              <Thread projectId={p.id} type="rfi" recordId={r.id} notes={notes} back={here} uid={u.uid} isAdmin={isAdmin} placeholder="Add a comment" form={r.status === "draft"} />
            </div>
          </div>
          <div className="stack">
            <div className="card">
              <h2>Details</h2>
              <dl className="kv">
                <dt>Raised by</dt><dd>{r.creator ?? "—"}</dd>
                <dt>Created</dt><dd>{dmy(r.created_at.slice(0, 10))}</dd>
                <dt>Ball in court</dt><dd>{r.ball ? <span className="ball"><Avatar name={r.ball} />{r.ball}</span> : "—"}</dd>
                <dt>Answered</dt><dd>{r.answered_at ? dmy(r.answered_at.slice(0, 10)) : "—"}</dd>
                {closedLike && <><dt>Closed</dt><dd>{r.closed_at ? dmy(r.closed_at.slice(0, 10)) : "—"}</dd></>}
              </dl>
            </div>
            <div className="card"><h2>Attachments</h2><Attachments projectId={p.id} type="rfi" recordId={r.id} files={files} back={here} canEdit={canEdit} /></div>
            {changes.length > 0 && (
              <div className="card">
                <h2>Linked changes</h2>
                {changes.map((c) => <div key={c.id}><Link href={`/projects/${p.id}/changes/${c.id}`}>CE {c.number} {c.title}</Link> <span className="muted small">{eur(c.amount)}</span></div>)}
              </div>
            )}
            {canEdit && (
              <form action={deleteRfi}><Hidden values={{ project_id: p.id, id: r.id }} />
                <ConfirmButton className="link muted small" message="Delete this RFI and its attachments for good?">Delete this RFI</ConfirmButton></form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
