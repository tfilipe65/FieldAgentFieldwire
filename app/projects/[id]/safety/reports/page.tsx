import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, dt, kb, today } from "@/lib/fmt";
import { uploadSafetyReports } from "@/app/actions/site-log";
import { deleteRecordFile } from "@/app/actions/records";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Avatar, Flash, Hidden, type SP } from "@/app/ui/bits";

type Doc = { id: number; name: string; original_name: string; mime: string; bytes: number; taken_on: string | null; uploaded_at: string; by: string | null };

export default async function SafetyReports({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const docs = await q<Doc>(
    `SELECT f.id, f.name, f.original_name, f.mime, f.bytes, f.taken_on, f.uploaded_at, u.name AS by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.project_id = $1 AND f.record_type = 'safety_report' ORDER BY f.taken_on DESC NULLS LAST, f.id DESC`, [p.id]);
  const base = `/projects/${p.id}/safety`;
  return (
    <>
      <div className="page-head">
        <h1>Safety</h1><span className="muted">Incidents, near misses, inspections and toolbox talks</span>
        <div className="tabs"><Link href={base}>Ledger</Link><Link href={`${base}/reports`} className="on">Site safety reports</Link></div>
      </div>
      <div className="main" style={{ maxWidth: 820 }}>
        <Flash sp={sp} ok="Posted." />
        {canEdit && (
          <form action={uploadSafetyReports} className="card" style={{ marginBottom: 16 }}>
            <Hidden values={{ project_id: p.id }} />
            <h2>Post a site safety report</h2>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <label className="f grow" style={{ minWidth: 240 }}><span>Title (one file)</span><input name="name" placeholder="Relatório de Seg. 18/11/2026" /></label>
              <label className="f"><span>Report date</span><input type="date" name="report_date" defaultValue={today()} /></label>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <input type="file" name="file" multiple required accept=".pdf,application/pdf,image/*,.doc,.docx,.xls,.xlsx" />
              <button>Post</button>
              <span className="muted small">PDFs are usual. Several files at once are posted one by one under their own names. Up to 25 MB each.</span>
            </div>
          </form>
        )}
        {docs.length === 0 ? <div className="empty">No site safety reports posted yet.</div> : (
          <div className="stack" style={{ gap: 14 }}>
            {docs.map((d) => {
              const pdf = d.mime === "application/pdf", img = d.mime.startsWith("image/");
              return (
                <div key={d.id} className="card post">
                  <div className="row" style={{ flexWrap: "nowrap", marginBottom: 8 }}>
                    <Avatar name={d.by} lg />
                    <div className="grow"><b>{d.by ?? "Someone"}</b> <span className="muted small">{dt(d.uploaded_at)}</span></div>
                    {d.taken_on && <span className="chip">Report date {dmy(d.taken_on)}</span>}
                  </div>
                  <h2 style={{ fontSize: 18, margin: "4px 0 10px" }}>{d.name}</h2>
                  <div className="attach">
                    <div className="attach-head">
                      <span className={`ftype ${pdf ? "pdf" : ""}`}>{pdf ? "PDF" : img ? "IMG" : "DOC"}</span>
                      <a className="grow" href={`/files/${d.id}`} target="_blank" title={d.original_name}><b>{d.original_name}</b> <span className="muted small">{kb(d.bytes)}</span></a>
                      <a className="btn ghost sm" href={`/files/${d.id}`} target="_blank">Open</a>
                      <a className="btn ghost sm" href={`/files/${d.id}?download=1`}>Download</a>
                      {canEdit && (
                        <form action={deleteRecordFile}><Hidden values={{ project_id: p.id, id: d.id, back: `${base}/reports` }} /><ConfirmButton className="link muted small" message="Delete this report?">delete</ConfirmButton></form>
                      )}
                    </div>
                    {(pdf || img) && (
                      <a className="attach-preview" href={`/files/${d.id}`} target="_blank" aria-label={`Open ${d.name}`}>
                        {pdf ? <iframe src={`/files/${d.id}#page=1&toolbar=0&navpanes=0&scrollbar=0&view=FitH`} title={d.name} loading="lazy" tabIndex={-1} /> : <img src={`/files/${d.id}`} alt={d.name} />}
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
