import { maxUploadMb } from "@/lib/storage";
import { dt, kb } from "@/lib/fmt";
import { deleteRecordFile, deleteRecordNote, postRecordNote, uploadRecordFiles } from "@/app/actions/records";
import type { AttachRow, Note, RecordType } from "@/lib/records";
import { Avatar, Hidden } from "./bits";
import { ConfirmButton } from "./Confirm";
import { getT } from "@/lib/i18n/server";

/** Comment thread (with official answers and status events) shared by RFIs, submittals and changes. */
/** `placeholder` is optional and must already be translated by the caller; the default is translated here. */
export async function Thread({ projectId, type, recordId, notes, back, uid, isAdmin, placeholder, form = true }: {
  projectId: number; type: RecordType; recordId: number; notes: Note[]; back: string; uid: number; isAdmin: boolean; placeholder?: string; form?: boolean;
}) {
  const { t } = await getT();
  return (
    <div className="stack">
      {form && <form action={postRecordNote} className="row" style={{ alignItems: "flex-start" }}>
        <Hidden values={{ project_id: projectId, record_type: type, record_id: recordId, back }} />
        <textarea name="body" rows={2} placeholder={placeholder ?? t("Add a comment")} required style={{ flex: 1 }} />
        <button>{t("Post")}</button>
      </form>}
      <div className="msgs">
        {[...notes].reverse().map((n) =>
          n.kind === "event" ? (
            <div key={n.id} className="muted small" style={{ padding: "2px 46px" }}>— {n.body} · {n.by ?? t("Someone")} · {dt(n.created_at)}</div>
          ) : (
            <div key={n.id} className="msg-item">
              <Avatar name={n.by} lg />
              <div className="bubble" style={n.kind === "official" ? { background: "#e3f5e8", border: "1px solid #b3dcc0" } : undefined}>
                <div className="who">
                  {n.by ?? t("Deleted user")} · {dt(n.created_at)}{n.kind === "official" && <b style={{ color: "#1c7a37" }}> · {t("Official answer")}</b>}
                  {(n.user_id === uid || isAdmin) && (
                    <form action={deleteRecordNote} style={{ display: "inline" }}><Hidden values={{ project_id: projectId, id: n.id, back }} />{" "}<button className="link muted small">{t("delete")}</button></form>
                  )}
                </div>
                {n.body}
              </div>
            </div>
          ))}
        {notes.length === 0 && <div className="muted">{t("Nothing yet.")}</div>}
      </div>
    </div>
  );
}

export async function Attachments({ projectId, type, recordId, files, back, canEdit }: {
  projectId: number; type: RecordType; recordId: number; files: AttachRow[]; back: string; canEdit: boolean;
}) {
  const { t } = await getT();
  return (
    <div className="stack">
      {files.length === 0 && <div className="muted">{t("No attachments.")}</div>}
      {files.length > 0 && (
        <div className="thumbs">
          {files.map((f) => (
            <div key={f.id} style={{ display: "grid", gap: 4 }}>
              {f.mime.startsWith("image/") && <a href={`/files/${f.id}`} target="_blank"><img src={`/files/${f.id}`} alt={f.name} /></a>}
              {f.mime === "application/pdf" ? (
                // a PDF opens in place, right under its name, so it can be read without leaving the page
                <details className="pdfview">
                  <summary className="filechip" title={`${f.original_name} · ${kb(f.bytes)}`}>📎 {f.original_name.length > 28 ? f.original_name.slice(0, 26) + "…" : f.original_name} <span className="muted small">{t("view")}</span></summary>
                  <iframe src={`/files/${f.id}`} title={f.original_name} loading="lazy" />
                  <div className="row" style={{ gap: 8, marginTop: 4 }}>
                    <a className="small" href={`/files/${f.id}`} target="_blank">{t("Open in new tab")}</a>
                    <a className="small" href={`/files/${f.id}?download=1`}>{t("Download")}</a>
                  </div>
                </details>
              ) : (
                <span className="row" style={{ gap: 6 }}>
                  <a className="filechip" href={`/files/${f.id}?download=1`} title={`${f.original_name} · ${kb(f.bytes)}`}>📎 {f.original_name.length > 28 ? f.original_name.slice(0, 26) + "…" : f.original_name}</a>
                </span>
              )}
              {canEdit && (
                <form action={deleteRecordFile}><Hidden values={{ project_id: projectId, id: f.id, back }} /><ConfirmButton className="link muted small" message={t("Remove this attachment?")}>{t("remove")}</ConfirmButton></form>
              )}
            </div>
          ))}
        </div>
      )}
      {canEdit && (
        <form action={uploadRecordFiles} className="dropzone">
          <Hidden values={{ project_id: projectId, record_type: type, record_id: recordId, back }} />
          <input type="file" name="file" multiple required />
          <button className="ghost">{t("Attach")}</button>
          <span className="muted small">{t("Up to {mb} MB each", { mb: maxUploadMb() })}</span>
        </form>
      )}
    </div>
  );
}
