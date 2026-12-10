import { maxUploadMb } from "@/lib/storage";
import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, kb } from "@/lib/fmt";
import { deleteFile, renameFile, uploadFiles } from "@/app/actions/files";
import { Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";

type FileItem = { id: number; name: string; original_name: string; folder: string | null; mime: string; bytes: number; uploaded_at: string; by: string | null };

export default async function Files({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const { t } = await getT();
  const folder = sv(sp, "folder");
  const edit = Number(sv(sp, "edit")) || null;
  const folders = await q<{ folder: string; n: number }>(
    "SELECT folder, count(*)::int AS n FROM files WHERE project_id = $1 AND kind = 'file' AND task_id IS NULL AND record_type IS NULL AND folder IS NOT NULL GROUP BY folder ORDER BY folder", [p.id]);
  const rows = await q<FileItem>(
    `SELECT f.id, f.name, f.original_name, f.folder, f.mime, f.bytes, f.uploaded_at, u.name AS by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.project_id = $1 AND f.kind = 'file' AND f.task_id IS NULL AND f.record_type IS NULL ${folder ? "AND f.folder = $2" : ""} ORDER BY f.uploaded_at DESC`, folder ? [p.id, folder] : [p.id]);
  const base = `/projects/${p.id}/files`;
  const back = folder ? `${base}?folder=${encodeURIComponent(folder)}` : base;
  return (
    <>
      <div className="page-head"><h1>{t("Files")}</h1><span className="muted">{rows.length === 1 ? t("1 file") : t("{n} files", { n: rows.length })}</span></div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        {canEdit && (
          <form action={uploadFiles} className="dropzone" style={{ marginBottom: 14 }}>
            <Hidden values={{ project_id: p.id, kind: "file", back }} />
            <b>{t("Upload files")}</b>
            <input type="file" name="file" multiple required />
            <input name="folder" placeholder={t("Folder (optional)")} list="folders" defaultValue={folder} style={{ width: 160 }} />
            <datalist id="folders">{folders.map((a) => <option key={a.folder} value={a.folder} />)}</datalist>
            <button>{t("Upload")}</button><span className="muted small">{t("Up to {mb} MB per file", { mb: maxUploadMb() })}</span>
          </form>
        )}
        {folders.length > 0 && (
          <div className="pillnav" style={{ marginBottom: 14 }}>
            <Link href={href(base, sp, { folder: null })} className={folder ? "" : "on"}>{t("All files")}</Link>
            {folders.map((a) => <Link key={a.folder} href={href(base, sp, { folder: a.folder })} className={folder === a.folder ? "on" : ""}>📁 {a.folder} ({a.n})</Link>)}
          </div>
        )}
        {rows.length === 0 ? <div className="empty">{t("No files yet. Upload specs, contracts, PDFs, anything the team needs on hand.")}</div> : (
          <table className="t">
            <thead><tr><th>{t("Name")}</th><th>{t("Folder")}</th><th>{t("Type")}</th><th className="n">{t("Size")}</th><th>{t("Added")}</th><th>{t("By")}</th><th></th></tr></thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id}>
                  <td><a href={`/files/${f.id}`} target="_blank"><b>{f.name}</b></a><div className="muted small">{f.original_name}</div></td>
                  <td>{f.folder}</td><td className="muted small">{f.mime.split("/")[1]?.slice(0, 20)}</td><td className="n">{kb(f.bytes)}</td>
                  <td>{dmy(f.uploaded_at.slice(0, 10))}</td><td>{f.by}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <a className="btn ghost sm" href={`/files/${f.id}?download=1`}>{t("Download")}</a>{" "}
                    {canEdit && <Link className="btn ghost sm" href={href(base, sp, { edit: String(f.id) })}>{t("Rename")}</Link>}{" "}
                    {canEdit && <form action={deleteFile} style={{ display: "inline" }}><Hidden values={{ project_id: p.id, id: f.id, back }} /><ConfirmButton className="ghost sm" message={t("Delete this file?")}>{t("Delete")}</ConfirmButton></form>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {canEdit && edit && rows.find((f) => f.id === edit) && (
        <div className="modal-bg">
          <form action={renameFile} className="modal narrow">
            <Hidden values={{ project_id: p.id, id: edit, back }} />
            <h2>{t("Rename file")}</h2>
            <div className="stack">
              <label className="f"><span>{t("Name")}</span><input name="name" defaultValue={rows.find((f) => f.id === edit)!.name} required autoFocus /></label>
              <label className="f"><span>{t("Folder")}</span><input name="folder" defaultValue={rows.find((f) => f.id === edit)!.folder ?? ""} /></label>
              <div className="row"><button>{t("Save")}</button><Link className="btn ghost" href={back}>{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
