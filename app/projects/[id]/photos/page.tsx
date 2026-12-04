import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy } from "@/lib/fmt";
import { deleteFile, uploadFiles } from "@/app/actions/files";
import { Flash, Hidden, href, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";

type Photo = { id: number; name: string; folder: string | null; task_id: number | null; task_number: number | null; taken_on: string | null; uploaded_at: string; by: string | null };

export default async function Photos({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const { t } = await getT();
  const album = sv(sp, "album");
  const albums = await q<{ folder: string; n: number }>(
    "SELECT folder, count(*)::int AS n FROM files WHERE project_id = $1 AND kind = 'photo' AND folder IS NOT NULL GROUP BY folder ORDER BY folder", [p.id]);
  const rows = await q<Photo>(
    `SELECT f.id, f.name, f.folder, f.task_id, t.number AS task_number, f.taken_on, f.uploaded_at, u.name AS by
     FROM files f LEFT JOIN tasks t ON t.id = f.task_id LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.project_id = $1 AND f.kind = 'photo' ${album ? "AND f.folder = $2" : ""}
     ORDER BY COALESCE(f.taken_on, f.uploaded_at::date) DESC, f.uploaded_at DESC`, album ? [p.id, album] : [p.id]);
  const days = new Map<string, Photo[]>();
  for (const r of rows) { const d = r.taken_on ?? r.uploaded_at.slice(0, 10); days.set(d, [...(days.get(d) ?? []), r]); }
  const base = `/projects/${p.id}/photos`;
  const back = album ? `${base}?album=${encodeURIComponent(album)}` : base;
  return (
    <>
      <div className="page-head"><h1>{t("Photos")}</h1><span className="muted">{rows.length === 1 ? t("1 photo") : t("{n} photos", { n: rows.length })}</span></div>
      <div className="main">
        <Flash sp={sp} ok="Done." />
        {canEdit && (
          <form action={uploadFiles} className="dropzone" style={{ marginBottom: 14 }}>
            <Hidden values={{ project_id: p.id, kind: "photo", back }} />
            <b>{t("Add photos")}</b>
            <input type="file" name="file" accept="image/*" multiple required />
            <input name="folder" placeholder={t("Album (optional)")} list="albums" defaultValue={album} style={{ width: 160 }} />
            <datalist id="albums">{albums.map((a) => <option key={a.folder} value={a.folder} />)}</datalist>
            <button>{t("Upload")}</button>
          </form>
        )}
        {albums.length > 0 && (
          <div className="pillnav" style={{ marginBottom: 14 }}>
            <Link href={href(base, sp, { album: null })} className={album ? "" : "on"}>{t("All photos")}</Link>
            {albums.map((a) => <Link key={a.folder} href={href(base, sp, { album: a.folder })} className={album === a.folder ? "on" : ""}>{a.folder} ({a.n})</Link>)}
          </div>
        )}
        {rows.length === 0 && <div className="empty">{t("No photos yet. Photos added to a task show up here too.")}</div>}
        {[...days.entries()].map(([day, list]) => (
          <div key={day} style={{ marginBottom: 20 }}>
            <h2>{dmy(day)} <span className="muted" style={{ fontWeight: 400 }}>{list.length}</span></h2>
            <div className="gallery">
              {list.map((f) => (
                <figure key={f.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <a href={`/files/${f.id}`} target="_blank"><img src={`/files/${f.id}`} alt={f.name} loading="lazy" /></a>
                  <figcaption>
                    <div>{f.name}</div>
                    <div className="spread muted">
                      <span>{f.task_id ? <Link href={`/projects/${p.id}/tasks/${f.task_id}?tab=photos`}>{t("Task #{n}", { n: f.task_number ?? "" })}</Link> : f.folder ?? f.by}</span>
                      {canEdit && (
                        <form action={deleteFile}><Hidden values={{ project_id: p.id, id: f.id, back }} /><ConfirmButton className="ghost sm" message={t("Delete this photo?")}>✕</ConfirmButton></form>
                      )}
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
