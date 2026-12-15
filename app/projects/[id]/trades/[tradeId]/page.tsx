import { maxUploadMb } from "@/lib/storage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { CHANGE_AMOUNT, recordNotes } from "@/lib/records";
import { dmy, kb, today } from "@/lib/fmt";
import { CHANGE_STATUSES, RFI_STATUSES, SAFETY_KINDS, SUBMITTAL_STATUSES, TRADE_DOC_CATEGORIES, eur, optOf } from "@/lib/controls";
import { deleteRecordFile, uploadRecordFiles } from "@/app/actions/records";
import { Thread } from "@/app/ui/Record";
import { DocLine } from "@/app/ui/DocLine";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Badge, OptBadge, Flash, Hidden, sv, type SP } from "@/app/ui/bits";
import { getT } from "@/lib/i18n/server";

type Trade = { id: number; name: string; company: string | null; contact: string | null; phone: string | null; email: string | null; licence_no: string | null; insurance_expiry: string | null; active: boolean; notes: string | null };
type Doc = { id: number; name: string; original_name: string; mime: string; bytes: number; folder: string | null; taken_on: string | null; by: string | null };

export default async function TradePage({ params, searchParams }: { params: Promise<{ id: string; tradeId: string }>; searchParams: Promise<SP> }) {
  const { id, tradeId } = await params;
  const sp = await searchParams;
  const { u, p, canEdit, isAdmin } = await projectPage(id);
  const { t: tr, tag } = await getT();
  const tid = Number(tradeId);
  const t = Number.isInteger(tid) ? await q1<Trade>("SELECT * FROM trades WHERE id = $1 AND project_id = $2", [tid, p.id]) : null;
  if (!t) notFound();
  const [docs, rfis, subs, changes, safety, notes] = await Promise.all([
    q<Doc>(`SELECT f.id, f.name, f.original_name, f.mime, f.bytes, f.folder, f.taken_on, u.name AS by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
            WHERE f.record_type = 'trade' AND f.record_id = $1 ORDER BY f.uploaded_at DESC, f.id DESC`, [t.id]),
    q<{ id: number; number: number; subject: string; status: string; due_date: string | null }>("SELECT id, number, subject, status, due_date FROM rfis WHERE trade_id = $1 ORDER BY number DESC", [t.id]),
    q<{ id: number; number: number; title: string; status: string; revision: number }>("SELECT id, number, title, status, revision FROM submittals WHERE trade_id = $1 ORDER BY number DESC", [t.id]),
    q<{ id: number; number: number; title: string; status: string; co_number: number | null; amount: number }>(
      `SELECT c.id, c.number, c.title, c.status, c.co_number, ${CHANGE_AMOUNT} AS amount FROM changes c WHERE c.trade_id = $1 ORDER BY c.number DESC`, [t.id]),
    q<{ id: number; number: number; title: string; kind: string; status: string; entry_date: string }>("SELECT id, number, title, kind, status, entry_date FROM safety_entries WHERE trade_id = $1 ORDER BY entry_date DESC, id DESC", [t.id]),
    recordNotes("trade", t.id),
  ]);
  const base = `/projects/${p.id}/trades`, here = `${base}/${t.id}`;
  const cat = sv(sp, "cat");
  const shown = cat ? docs.filter((d) => (d.folder ?? "Other") === cat) : docs;
  const counts = new Map<string, number>();
  for (const d of docs) counts.set(d.folder ?? "Other", (counts.get(d.folder ?? "Other") ?? 0) + 1);
  const t0 = today(), soon = new Date(); soon.setDate(soon.getDate() + 30);
  const soonIso = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, "0")}-${String(soon.getDate()).padStart(2, "0")}`;
  const expired = !!t.insurance_expiry && t.insurance_expiry < t0, expiring = !!t.insurance_expiry && !expired && t.insurance_expiry <= soonIso;
  const approved = changes.filter((c) => c.status === "approved").reduce((a, c) => a + Number(c.amount), 0);
  const pending = changes.filter((c) => c.status === "pending" || c.status === "draft").reduce((a, c) => a + Number(c.amount), 0);

  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ {tr("Trades")}</Link>
        <h1>{t.name}{t.company && <span className="muted"> · {t.company}</span>}</h1>
        {!t.active && <span className="chip">{tr("inactive")}</span>}
        {canEdit && <Link className="btn ghost" href={`${base}?edit=${t.id}`} style={{ marginLeft: "auto" }}>{tr("Edit details")}</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            <div className="card">
              <h2>{tr("Documents")} <span className="muted small">{docs.length}</span></h2>
              <div className="muted small" style={{ marginBottom: 8 }}>{tr("Plans, quotes, contracts, invoices, insurance, site and incident photos: everything this subcontractor sends or produces, in one place.")}</div>
              {canEdit && (
                <form action={uploadRecordFiles} className="dropzone" style={{ marginBottom: 12 }}>
                  <Hidden values={{ project_id: p.id, record_type: "trade", record_id: t.id, back: here }} />
                  <select name="category" defaultValue={cat && TRADE_DOC_CATEGORIES.includes(cat) ? cat : TRADE_DOC_CATEGORIES[0]} aria-label={tr("Category")}>{TRADE_DOC_CATEGORIES.map((c) => <option key={c} value={c}>{tr(c)}</option>)}</select>
                  <input type="file" name="file" multiple required />
                  <button>{tr("Upload")}</button>
                  <span className="muted small">{tr("Up to {mb} MB each", { mb: maxUploadMb() })}</span>
                </form>
              )}
              {docs.length > 0 && (
                <div className="row" style={{ gap: 6, marginBottom: 10 }}>
                  <Link className={`chip${cat ? "" : " on"}`} href={here}>{tr("All {n}", { n: docs.length })}</Link>
                  {TRADE_DOC_CATEGORIES.filter((c) => counts.get(c)).map((c) => <Link key={c} className={`chip${cat === c ? " on" : ""}`} href={`${here}?cat=${encodeURIComponent(c)}`}>{tr(c)} {counts.get(c)}</Link>)}
                </div>
              )}
              {shown.length === 0 ? <div className="muted">{docs.length ? tr("Nothing in this category.") : tr("Nothing uploaded yet.")}</div> : (
                <div className="rlist">
                  {shown.map((d) => (
                    <DocLine key={d.id} id={d.id} name={d.original_name} mime={d.mime} title={`${d.original_name} · ${kb(d.bytes)}`} chip={cat ? undefined : tr(d.folder ?? "Other")} meta={`${dmy(d.taken_on)}${d.by ? ` · ${d.by}` : ""}`}>
                      {canEdit && <form action={deleteRecordFile}><Hidden values={{ project_id: p.id, id: d.id, back: here }} /><ConfirmButton className="link muted small" message={tr("Remove this document?")}>{tr("remove")}</ConfirmButton></form>}
                    </DocLine>
                  ))}
                </div>
              )}
            </div>

            <div className="card">
              <h2>{tr("Records")}</h2>
              <h3 className="small muted" style={{ margin: "4px 0" }}>{tr("RFIs · {n}", { n: rfis.length })}</h3>
              {rfis.length === 0 ? <div className="muted small">{tr("None.")}</div> : <table className="t"><tbody>{rfis.map((r) => (
                <tr key={r.id}><td className="muted">RFI {r.number}</td><td><Link href={`/projects/${p.id}/rfis/${r.id}`}><b>{r.subject}</b></Link></td><td><OptBadge list={RFI_STATUSES} k={r.status} /></td><td className="muted small">{dmy(r.due_date)}</td></tr>))}</tbody></table>}
              <h3 className="small muted" style={{ margin: "12px 0 4px" }}>{tr("Submittals · {n}", { n: subs.length })}</h3>
              {subs.length === 0 ? <div className="muted small">{tr("None.")}</div> : <table className="t"><tbody>{subs.map((r) => (
                <tr key={r.id}><td className="muted">SUB {r.number}{r.revision > 0 && `.${r.revision}`}</td><td><Link href={`/projects/${p.id}/submittals/${r.id}`}><b>{r.title}</b></Link></td><td><OptBadge list={SUBMITTAL_STATUSES} k={r.status} /></td></tr>))}</tbody></table>}
              <h3 className="small muted" style={{ margin: "12px 0 4px" }}>{tr("Variations · {n}", { n: changes.length })}</h3>
              {changes.length === 0 ? <div className="muted small">{tr("None.")}</div> : <table className="t"><tbody>{changes.map((r) => (
                <tr key={r.id}><td className="muted">{r.co_number ? `VO ${r.co_number}` : `VE ${r.number}`}</td><td><Link href={`/projects/${p.id}/changes/${r.id}`}><b>{r.title}</b></Link></td><td><OptBadge list={CHANGE_STATUSES} k={r.status} /></td><td className="n">{Number(r.amount) ? eur(Number(r.amount), tag) : ""}</td></tr>))}</tbody></table>}
              <h3 className="small muted" style={{ margin: "12px 0 4px" }}>{tr("Safety · {n}", { n: safety.length })}</h3>
              {safety.length === 0 ? <div className="muted small">{tr("None.")}</div> : <table className="t"><tbody>{safety.map((r) => (
                <tr key={r.id}><td className="muted">{dmy(r.entry_date)}</td><td><Link href={`/projects/${p.id}/safety?edit=${r.id}`}><b>{r.title}</b></Link></td><td className="small">{tr(optOf(SAFETY_KINDS, r.kind).label)}</td><td>{r.status === "open" ? <Badge label="Open" color="#e5484d" /> : <span className="muted small">{tr("Closed")}</span>}</td></tr>))}</tbody></table>}
            </div>

            <div className="card"><h2>{tr("Notes and conversations")}</h2>
              <Thread projectId={p.id} type="trade" recordId={t.id} notes={notes} back={here} uid={u.uid} isAdmin={isAdmin} placeholder={tr("Add a note, for example what was agreed on the phone")} /></div>
          </div>

          <div className="stack">
            <div className="card">
              <h2>{tr("Contact")}</h2>
              <dl className="kv">
                <dt>{tr("Company")}</dt><dd>{t.company ?? "—"}</dd>
                <dt>{tr("Contact")}</dt><dd>{t.contact ?? "—"}</dd>
                <dt>{tr("Phone")}</dt><dd>{t.phone ? <a href={`tel:${t.phone}`}>{t.phone}</a> : "—"}</dd>
                <dt>{tr("E-mail")}</dt><dd>{t.email ? <a href={`mailto:${t.email}`}>{t.email}</a> : "—"}</dd>
                <dt>{tr("Licence")}</dt><dd>{t.licence_no ?? "—"}</dd>
                <dt>{tr("Insurance until")}</dt><dd className={expired ? "overdue" : ""} style={expiring ? { color: "#b87400", fontWeight: 600 } : undefined}>{t.insurance_expiry ? `${dmy(t.insurance_expiry)}${expired ? ` ${tr("(expired)")}` : expiring ? ` ${tr("(soon)")}` : ""}` : "—"}</dd>
              </dl>
              {t.notes && <div className="small" style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{t.notes}</div>}
            </div>
            <div className="card">
              <h2>{tr("At a glance")}</h2>
              <dl className="kv">
                <dt>{tr("Open RFIs")}</dt><dd>{rfis.filter((r) => r.status === "open").length}</dd>
                <dt>{tr("Open submittals")}</dt><dd>{subs.filter((r) => ["draft", "open", "in_review", "revise"].includes(r.status)).length}</dd>
                <dt>{tr("Approved variations")}</dt><dd>{approved ? eur(approved, tag) : "—"}</dd>
                <dt>{tr("Variations pending")}</dt><dd>{pending ? eur(pending, tag) : "—"}</dd>
                <dt>{tr("Open safety items")}</dt><dd>{safety.filter((r) => r.status === "open").length}</dd>
                <dt>{tr("Documents")}</dt><dd>{docs.length}</dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
