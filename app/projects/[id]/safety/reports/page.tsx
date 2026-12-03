import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, kb, today } from "@/lib/fmt";
import { uploadSafetyReports } from "@/app/actions/site-log";
import { deleteRecordFile } from "@/app/actions/records";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Flash, Hidden, sv, type SP } from "@/app/ui/bits";

type Doc = { id: number; name: string; original_name: string; mime: string; bytes: number; taken_on: string | null; by: string | null };

export default async function SafetyReports({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const docs = await q<Doc>(
    `SELECT f.id, f.name, f.original_name, f.mime, f.bytes, f.taken_on, u.name AS by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.project_id = $1 AND f.record_type = 'safety_report' ORDER BY f.taken_on DESC NULLS LAST, f.id DESC`, [p.id]);
  const base = `/projects/${p.id}/safety`;
  // the report shown in the preview pane: the one clicked, else the newest
  const sel = docs.find((d) => String(d.id) === sv(sp, "open")) ?? docs[0];
  const kind = (d: Doc) => (d.mime === "application/pdf" ? "PDF" : d.mime.startsWith("image/") ? "IMG" : "DOC");
  return (
    <div className="paged">
      <div className="page-head">
        <h1>Safety</h1><span className="muted">Incidents, near misses, inspections and toolbox talks</span>
        <div className="tabs"><Link href={base}>Ledger</Link><Link href={`${base}/reports`} className="on">Site safety reports</Link></div>
      </div>
      <div className="reports">
        <div className="main reports-list">
          <Flash sp={sp} ok="Posted." />
          {canEdit && (
            <form action={uploadSafetyReports} className="card" style={{ marginBottom: 14 }}>
              <Hidden values={{ project_id: p.id }} />
              <h2>Post a site safety report</h2>
              <div className="row" style={{ alignItems: "flex-end" }}>
                <label className="f grow" style={{ minWidth: 200 }}><span>Title (one file)</span><input name="name" placeholder="Relatório de Seg. 18/11/2026" /></label>
                <label className="f"><span>Report date</span><input type="date" name="report_date" defaultValue={today()} /></label>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <input type="file" name="file" multiple required accept=".pdf,application/pdf,image/*,.doc,.docx,.xls,.xlsx" />
                <button>Post</button>
              </div>
              <div className="muted small" style={{ marginTop: 6 }}>PDFs are usual. Several files at once are posted one by one under their own names. Up to 25 MB each.</div>
            </form>
          )}
          {docs.length === 0 ? <div className="empty">No site safety reports posted yet.</div> : (
            <div className="rlist">
              {docs.map((d) => (
                <div key={d.id} className={`rrow${d.id === sel?.id ? " on" : ""}`}>
                  <span className={`ftype ${d.mime === "application/pdf" ? "pdf" : ""}`}>{kind(d)}</span>
                  <Link className="rtitle" href={`${base}/reports?open=${d.id}`} scroll={false} title={`${d.name} · ${d.original_name} · ${kb(d.bytes)}${d.by ? ` · posted by ${d.by}` : ""}`}>
                    <b>{d.name}</b> <span className="muted small">{d.original_name}</span>
                  </Link>
                  <span className="muted small rdate">{dmy(d.taken_on)}</span>
                  {canEdit && (
                    <form action={deleteRecordFile}><Hidden values={{ project_id: p.id, id: d.id, back: `${base}/reports` }} /><ConfirmButton className="link muted small" message="Delete this report?">delete</ConfirmButton></form>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="reports-pane">
          {!sel ? <div className="empty" style={{ margin: 24 }}>Posted reports open here.</div> : (
            <>
              <div className="pane-head">
                <b className="grow">{sel.name}</b>
                <a className="btn ghost sm" href={`/files/${sel.id}`} target="_blank">Open in new tab</a>
                <a className="btn ghost sm" href={`/files/${sel.id}?download=1`}>Download</a>
              </div>
              {sel.mime === "application/pdf" ? <iframe key={sel.id} src={`/files/${sel.id}`} title={sel.name} />
                : sel.mime.startsWith("image/") ? <div className="pane-img"><img src={`/files/${sel.id}`} alt={sel.name} /></div>
                : <div className="empty" style={{ margin: 24 }}>This file type can&apos;t be previewed here. Use Download to open it.</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
