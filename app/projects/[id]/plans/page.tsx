import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { sheetsOf } from "@/lib/queries";
import { dmy } from "@/lib/fmt";
import { createFolder, deleteFolder, deleteSheet, uploadSheet } from "@/app/actions/plans";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { PendingButton } from "@/app/ui/Pending";
import { getT } from "@/lib/i18n/server";

export default async function Plans({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { t } = await getT();
  const { p, canEdit } = await projectPage(id);
  const [folders, sheets] = await Promise.all([
    q<{ id: number; name: string }>("SELECT id, name FROM plan_folders WHERE project_id = $1 ORDER BY sort, name", [p.id]),
    sheetsOf(p.id),
  ]);
  const base = `/projects/${p.id}/plans`;
  const groups = [...folders.map((f) => ({ ...f, list: sheets.filter((s) => s.folder_id === f.id) })), { id: 0, name: t("No folder"), list: sheets.filter((s) => s.folder_id === null) }]
    .filter((g) => g.id !== 0 || g.list.length > 0);
  return (
    <>
      <div className="page-head">
        <h1>{t("Plans")}</h1><span className="muted">{sheets.length === 1 ? t("1 sheet") : t("{n} sheets", { n: sheets.length })}</span>
        {canEdit && <div className="row" style={{ marginLeft: "auto" }}>
          <Link className="btn ghost" href={`${base}?folder=1`}>{t("+ Folder")}</Link>
          <Link className="btn" href={`${base}?upload=1`}>{t("+ Upload plan")}</Link>
        </div>}
      </div>
      <div className="main">
        <Flash sp={sp} />
        {sheets.length === 0 && <div className="empty">{t("No plans yet. Upload a floor plan (PNG, JPG, SVG or PDF) to start dropping task pins on it.")}</div>}
        {groups.map((g) => (
          <div key={g.id} style={{ marginBottom: 22 }}>
            <div className="spread" style={{ marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>📁 {g.name} <span className="muted" style={{ fontWeight: 400 }}>{g.list.length}</span></h2>
              {canEdit && g.id !== 0 && g.list.length === 0 && (
                <form action={deleteFolder}><Hidden values={{ project_id: p.id, id: g.id }} /><ConfirmButton className="ghost sm" message={t("Delete this empty folder?")}>{t("Delete folder")}</ConfirmButton></form>
              )}
            </div>
            {g.list.length === 0 ? <div className="muted small">{t("Empty folder")}</div> : (
              <table className="t">
                <thead><tr><th style={{ width: 90 }}></th><th>{t("Sheet")}</th><th>{t("Title")}</th><th>{t("Version")}</th><th className="n">{t("Pins")}</th><th>{t("Updated")}</th>{canEdit && <th></th>}</tr></thead>
                <tbody>
                  {g.list.map((s) => (
                    <tr key={s.id}>
                      <td>{s.mime.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <Link href={`${base}/${s.id}`}><img src={`/files/${s.file_id}`} alt="" style={{ width: 80, height: 54, objectFit: "cover", border: "1px solid var(--line)", borderRadius: 4, display: "block", background: "#eef2f6" }} /></Link>
                      ) : <span className="muted">PDF</span>}</td>
                      <td><Link href={`${base}/${s.id}`}><b>{s.number}</b></Link></td>
                      <td>{s.title}</td>
                      <td>v{s.version_no}{s.versions > 1 && <span className="muted small"> {t("({n} versions)", { n: s.versions })}</span>}</td>
                      <td className="n">{s.pins}</td>
                      <td>{dmy(s.uploaded_at.slice(0, 10))}</td>
                      {canEdit && <td className="n"><form action={deleteSheet}><Hidden values={{ project_id: p.id, id: s.id }} /><ConfirmButton className="ghost sm" message={t("Delete {name} with all its versions and markups? Tasks pinned on it stay, but lose their pin. This cannot be undone.", { name: `${s.number} ${s.title}` })}>{t("Delete")}</ConfirmButton></form></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>

      {canEdit && sp.upload === "1" && (
        <div className="modal-bg">
          <form action={uploadSheet} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("Upload plan")}</h2>
            <div className="stack">
              <label className="f"><span>{t("File (PNG, JPG, SVG, PDF, DWG, DXF or DWFX) *")}</span><input type="file" name="file" accept="image/*,application/pdf,.dwg,.dxf,.dwfx" required /></label>
              <label className="f"><span>{t("Sheet number")}</span><input name="number" placeholder="A-103" /></label>
              <label className="f"><span>{t("Title")}</span><input name="title" placeholder={t("Roof plan")} /></label>
              <label className="f"><span>{t("Folder")}</span>
                <select name="folder_id" defaultValue=""><option value="">{t("No folder")}</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <div className="row" style={{ flexWrap: "wrap" }}><PendingButton wait={t("Uploading and reading the file. A drawing (DWG, DXF, DWFX) can take a minute: keep this page open and press Upload once.")}>{t("Upload")}</PendingButton><Link className="btn ghost" href={base}>{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
      {canEdit && sp.folder === "1" && (
        <div className="modal-bg">
          <form action={createFolder} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>{t("New folder")}</h2>
            <div className="stack">
              <label className="f"><span>{t("Name")}</span><input name="name" required autoFocus /></label>
              <div className="row"><button>{t("Create")}</button><Link className="btn ghost" href={base}>{t("Cancel")}</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
