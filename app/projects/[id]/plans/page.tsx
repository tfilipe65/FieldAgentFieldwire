import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { sheetsOf } from "@/lib/queries";
import { dmy } from "@/lib/fmt";
import { createFolder, deleteFolder, uploadSheet } from "@/app/actions/plans";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";

export default async function Plans({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const [folders, sheets] = await Promise.all([
    q<{ id: number; name: string }>("SELECT id, name FROM plan_folders WHERE project_id = $1 ORDER BY sort, name", [p.id]),
    sheetsOf(p.id),
  ]);
  const base = `/projects/${p.id}/plans`;
  const groups = [...folders.map((f) => ({ ...f, list: sheets.filter((s) => s.folder_id === f.id) })), { id: 0, name: "No folder", list: sheets.filter((s) => s.folder_id === null) }]
    .filter((g) => g.id !== 0 || g.list.length > 0);
  return (
    <>
      <div className="page-head">
        <h1>Plans</h1><span className="muted">{sheets.length} sheet{sheets.length === 1 ? "" : "s"}</span>
        {canEdit && <div className="row" style={{ marginLeft: "auto" }}>
          <Link className="btn ghost" href={`${base}?folder=1`}>+ Folder</Link>
          <Link className="btn" href={`${base}?upload=1`}>+ Upload plan</Link>
        </div>}
      </div>
      <div className="main">
        <Flash sp={sp} />
        {sheets.length === 0 && <div className="empty">No plans yet. Upload a floor plan (PNG, JPG, SVG or PDF) to start dropping task pins on it.</div>}
        {groups.map((g) => (
          <div key={g.id} style={{ marginBottom: 22 }}>
            <div className="spread" style={{ marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>📁 {g.name} <span className="muted" style={{ fontWeight: 400 }}>{g.list.length}</span></h2>
              {canEdit && g.id !== 0 && g.list.length === 0 && (
                <form action={deleteFolder}><Hidden values={{ project_id: p.id, id: g.id }} /><ConfirmButton className="ghost sm" message="Delete this empty folder?">Delete folder</ConfirmButton></form>
              )}
            </div>
            {g.list.length === 0 ? <div className="muted small">Empty folder</div> : (
              <table className="t">
                <thead><tr><th style={{ width: 90 }}></th><th>Sheet</th><th>Title</th><th>Version</th><th className="n">Pins</th><th>Updated</th></tr></thead>
                <tbody>
                  {g.list.map((s) => (
                    <tr key={s.id}>
                      <td>{s.mime.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <Link href={`${base}/${s.id}`}><img src={`/files/${s.file_id}`} alt="" style={{ width: 80, height: 54, objectFit: "cover", border: "1px solid var(--line)", borderRadius: 4, display: "block", background: "#eef2f6" }} /></Link>
                      ) : <span className="muted">PDF</span>}</td>
                      <td><Link href={`${base}/${s.id}`}><b>{s.number}</b></Link></td>
                      <td>{s.title}</td>
                      <td>v{s.version_no}{s.versions > 1 && <span className="muted small"> ({s.versions} versions)</span>}</td>
                      <td className="n">{s.pins}</td>
                      <td>{dmy(s.uploaded_at.slice(0, 10))}</td>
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
            <h2>Upload plan</h2>
            <div className="stack">
              <label className="f"><span>File (PNG, JPG, SVG or PDF) *</span><input type="file" name="file" accept="image/*,application/pdf" required /></label>
              <label className="f"><span>Sheet number</span><input name="number" placeholder="A-103" /></label>
              <label className="f"><span>Title</span><input name="title" placeholder="Roof plan" /></label>
              <label className="f"><span>Folder</span>
                <select name="folder_id" defaultValue=""><option value="">No folder</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <div className="row"><button>Upload</button><Link className="btn ghost" href={base}>Cancel</Link></div>
            </div>
          </form>
        </div>
      )}
      {canEdit && sp.folder === "1" && (
        <div className="modal-bg">
          <form action={createFolder} className="modal narrow">
            <Hidden values={{ project_id: p.id }} />
            <h2>New folder</h2>
            <div className="stack">
              <label className="f"><span>Name</span><input name="name" required autoFocus /></label>
              <div className="row"><button>Create</button><Link className="btn ghost" href={base}>Cancel</Link></div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
