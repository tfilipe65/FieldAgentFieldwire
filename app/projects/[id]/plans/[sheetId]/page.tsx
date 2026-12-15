import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignable, categories, locations, sheetsOf } from "@/lib/queries";
import { dmy } from "@/lib/fmt";
import { deleteSheet, deleteVersion, saveSheet, uploadVersion } from "@/app/actions/plans";
import { Flash, Hidden, sv, href, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { PendingButton } from "@/app/ui/Pending";
import { PdfView } from "./PdfView";
import { getT } from "@/lib/i18n/server";
import { PlanViewer, type Mark, type Pin } from "./PlanViewer";

export default async function SheetPage({ params, searchParams }: { params: Promise<{ id: string; sheetId: string }>; searchParams: Promise<SP> }) {
  const { id, sheetId } = await params;
  const sp = await searchParams;
  const { t } = await getT();
  const { p, canEdit } = await projectPage(id);
  const sheet = await q1<{ id: number; number: string; title: string; folder_id: number | null; scale_ppu: number | null }>(
    "SELECT id, number, title, folder_id, scale_ppu FROM plan_sheets WHERE id = $1 AND project_id = $2", [Number(sheetId), p.id]);
  if (!sheet) notFound();
  const versions = await q<{ version_no: number; file_id: number; mime: string; note: string | null; uploaded_at: string; name: string | null }>(
    `SELECT v.version_no, v.file_id, f.mime, v.note, v.uploaded_at, u.name FROM plan_versions v JOIN files f ON f.id = v.file_id
     LEFT JOIN users u ON u.id = v.uploaded_by WHERE v.sheet_id = $1 ORDER BY v.version_no DESC`, [sheet.id]);
  const latest = versions[0];
  const wanted = Number(sv(sp, "v"));
  const cur = versions.find((v) => v.version_no === wanted) ?? latest;
  const cmp = versions.find((v) => v.version_no === Number(sv(sp, "cmp")) && v.version_no !== cur.version_no);
  const [sheets, folders, cats, locs, people] = await Promise.all([
    sheetsOf(p.id),
    q<{ id: number; name: string }>("SELECT id, name FROM plan_folders WHERE project_id = $1 ORDER BY sort, name", [p.id]),
    categories(p.id), locations(p.id), assignable(p.id)]);
  const pinRows = await q<{ id: number; number: number; title: string; status: string; pin_x: number; pin_y: number; assignee: string | null }>(
    `SELECT t.id, t.number, t.title, t.status, t.pin_x, t.pin_y, u.name AS assignee FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
     WHERE t.sheet_id = $1 AND t.pin_x IS NOT NULL AND t.status = ANY($2) ORDER BY t.number`,
    [sheet.id, sv(sp, "show") === "all" ? ["p1", "p2", "p3", "completed", "verified"] : ["p1", "p2", "p3", "completed"]]);
  const pins: Pin[] = pinRows.map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status, x: Number(r.pin_x), y: Number(r.pin_y), assignee: r.assignee }));
  const markups = await q<Mark>("SELECT id, kind, color, data FROM plan_markups WHERE sheet_id = $1 ORDER BY id", [sheet.id]);
  const base = `/projects/${p.id}/plans`;
  const here = `${base}/${sheet.id}`;
  const folderName = (fid: number | null) => folders.find((f) => f.id === fid)?.name ?? t("No folder");
  const grouped = [...folders.map((f) => f.id), null].map((fid) => ({ fid, list: sheets.filter((s) => s.folder_id === fid) })).filter((g) => g.list.length);

  return (
    <>
      <div className="page-head">
        <Link href={base} className="btn ghost sm">‹ {t("Plans")}</Link>
        <div>
          <div className="crumb small muted">📁 {folderName(sheet.folder_id)}</div>
          <h1 style={{ margin: 0 }}>{sheet.number} <span className="muted" style={{ fontWeight: 400 }}>{sheet.title}</span></h1>
        </div>
        <div className="row" style={{ marginLeft: "auto" }}>
          <form className="row" action={here} style={{ gap: 6 }}>
            <label className="row small" style={{ gap: 4 }}>{t("Version")}
              <select name="v" defaultValue={String(cur.version_no)}>{versions.map((v) => <option key={v.version_no} value={v.version_no}>v{v.version_no} · {dmy(v.uploaded_at.slice(0, 10))}</option>)}</select></label>
            {versions.length > 1 && (
              <label className="row small" style={{ gap: 4 }}>{t("Compare with")}
                <select name="cmp" defaultValue={cmp ? String(cmp.version_no) : ""}><option value="">—</option>{versions.filter((v) => v.version_no !== cur.version_no).map((v) => <option key={v.version_no} value={v.version_no}>v{v.version_no}</option>)}</select></label>
            )}
            <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="show" value="all" defaultChecked={sv(sp, "show") === "all"} /> {t("Show verified")}</label>
            <button className="ghost sm">{t("Apply")}</button>
          </form>
          {canEdit && <Link className="btn ghost sm" href={href(here, sp, { edit: "1" })}>{t("Sheet options")}</Link>}
        </div>
      </div>
      <Flash sp={sp} />
      <div className="plan-layout">
        <div className="plan-list noprint">
          {grouped.map((g) => {
            const here = g.fid === sheet.folder_id;
            return (
              <details key={g.fid ?? "none"} open={here} className={`ftree${here ? " here" : ""}`}>
                <summary className="folder"><span className="fico">{here ? "📂" : "📁"}</span> {folderName(g.fid)} <span className="fcount">{g.list.length}</span></summary>
                {g.list.map((s) => (
                  <Link key={s.id} href={`${base}/${s.id}`} className={`sheet${s.id === sheet.id ? " on" : ""}`} aria-current={s.id === sheet.id ? "page" : undefined}>
                    <b>{s.number}</b><div className="muted small">{s.title} · {s.pins === 1 ? t("1 pin") : t("{n} pins", { n: s.pins })}</div>
                  </Link>
                ))}
              </details>
            );
          })}
        </div>
        {cur.mime === "application/pdf" ? (
          <PdfView key={cur.file_id} url={`/files/${cur.file_id}`} projectId={p.id} sheetId={sheet.id} versionNo={cur.version_no} canEdit={canEdit && cur.version_no === latest.version_no} />
        ) : <PlanViewer
          key={`${sheet.id}-${cur.version_no}`}
          projectId={p.id} sheetId={sheet.id} scalePpu={sheet.scale_ppu}
          sheetUrl={`/files/${cur.file_id}`} imageUrl={cur.mime.startsWith("image/") ? `/files/${cur.file_id}` : null}
          ghostUrl={cmp && cmp.mime.startsWith("image/") ? `/files/${cmp.file_id}` : null} isPdf={cur.mime === "application/pdf"}
          pins={pins} markups={markups} canEdit={canEdit && cur.version_no === latest.version_no}
          cats={cats.map((c) => ({ id: c.id, name: c.name }))} people={people} locs={locs.map((l) => ({ id: l.id, name: l.name, depth: l.depth }))}
          focusTask={Number(sv(sp, "task")) || null}
        />}
      </div>

      {canEdit && sp.edit === "1" && (
        <div className="modal-bg">
          <div className="modal">
            <h2>{t("Sheet options")}</h2>
            <form action={saveSheet} className="stack" style={{ marginBottom: 18 }}>
              <Hidden values={{ project_id: p.id, id: sheet.id, back: here }} />
              <div className="fields">
                <label className="f"><span>{t("Sheet number")}</span><input name="number" defaultValue={sheet.number} required /></label>
                <label className="f"><span>{t("Title")}</span><input name="title" defaultValue={sheet.title} required /></label>
                <label className="f"><span>{t("Folder")}</span>
                  <select name="folder_id" defaultValue={sheet.folder_id ?? ""}><option value="">{t("No folder")}</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              </div>
              <div className="row"><button>{t("Save")}</button><Link className="btn ghost" href={here}>{t("Close")}</Link></div>
            </form>
            <h3>{t("Upload a new version")}</h3>
            <form action={uploadVersion} className="dropzone" style={{ marginBottom: 18 }}>
              <Hidden values={{ project_id: p.id, sheet_id: sheet.id }} />
              <input type="file" name="file" accept="image/*,application/pdf,.dwg,.dxf,.dwfx" required />
              <input name="note" placeholder={t("What changed? (optional)")} style={{ flex: 1 }} />
              <PendingButton wait={t("Uploading and reading the file. A drawing (DWG, DXF, DWFX) can take a minute: keep this page open and press Upload once.")}>{t("Upload version")}</PendingButton>
            </form>
            <h3>{t("Version history")}</h3>
            <table className="t" style={{ marginBottom: 18 }}>
              <tbody>{versions.map((v) => <tr key={v.version_no}><td>v{v.version_no}</td><td>{dmy(v.uploaded_at.slice(0, 10))}</td><td>{v.name}</td><td className="muted">{v.note}</td>
                {versions.length > 1 && <td className="n"><form action={deleteVersion}><Hidden values={{ project_id: p.id, sheet_id: sheet.id, version_no: v.version_no }} /><ConfirmButton className="ghost sm" message={t("Delete version v{n}? The file is removed for good.", { n: v.version_no })}>{t("Delete")}</ConfirmButton></form></td>}</tr>)}</tbody>
            </table>
            <form action={deleteSheet}>
              <Hidden values={{ project_id: p.id, id: sheet.id }} />
              <ConfirmButton className="danger" message={t("Delete this sheet, all its versions and markups? Tasks pinned on it stay, but lose their pin.")}>{t("Delete sheet")}</ConfirmButton>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
