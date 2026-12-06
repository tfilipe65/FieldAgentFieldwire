import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { categories, locations, tagsOf } from "@/lib/queries";
import { STATUSES } from "@/lib/status";
import { archiveProject, deleteProject, saveProject } from "@/app/actions/projects";
import { addCategory, addLocation, addTag, deleteCategory, deleteLocation, deleteTag, renameLocation } from "@/app/actions/settings";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";

export default async function Settings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, isAdmin } = await projectPage(id);
  const { t: tr } = await getT();
  if (!isAdmin) notFound();
  const [locs, cats, tags] = await Promise.all([locations(p.id), categories(p.id), tagsOf(p.id)]);
  const h = { project_id: p.id };
  return (
    <>
      <div className="page-head"><h1>{tr("Project settings")}</h1></div>
      <div className="main">
        <Flash sp={sp} />
        <div className="grid c2">
          <form action={saveProject} className="card">
            <Hidden values={h} />
            <h2>{tr("Project details")}</h2>
            <div className="fields">
              <label className="f wide"><span>{tr("Name")}</span><input name="name" defaultValue={p.name} required /></label>
              <label className="f"><span>{tr("Code")}</span><input name="code" defaultValue={p.code ?? ""} /></label>
              <label className="f"><span>{tr("Address")}</span><input name="address" defaultValue={p.address ?? ""} /></label>
              <label className="f wide"><span>{tr("Description")}</span><textarea name="description" rows={3} defaultValue={p.description ?? ""} /></label>
            </div>
            <div style={{ marginTop: 12 }}><button>{tr("Save")}</button></div>
          </form>

          <div className="card">
            <h2>{tr("Task statuses")}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>{tr("The five standard statuses every project starts with. (Custom status names are not supported yet.)")}</p>
            <div className="row">{STATUSES.map((s) => <span key={s.key} className="status" style={{ borderColor: s.color, color: s.color }}><i style={{ background: s.color }} />{tr(s.label)}</span>)}</div>
          </div>

          <div className="card">
            <h2>{tr("Locations")}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>{tr("Building, floor, room: the hierarchy tasks are filed under.")}</p>
            {locs.map((l) => (
              <div key={l.id} className="check" style={{ paddingLeft: l.depth * 20 }}>
                <form action={renameLocation} className="row grow" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <Hidden values={{ ...h, id: l.id }} /><input name="name" defaultValue={l.name} style={{ flex: 1, border: "1px solid transparent", background: "transparent" }} />
                  <button className="ghost sm">{tr("Rename")}</button>
                </form>
                <form action={deleteLocation}><Hidden values={{ ...h, id: l.id }} /><ConfirmButton className="link muted" message={tr("Delete {name} and everything inside it?", { name: l.name })}>✕</ConfirmButton></form>
              </div>
            ))}
            <form action={addLocation} className="row" style={{ marginTop: 10 }}>
              <Hidden values={h} />
              <input name="name" placeholder={tr("New location")} required style={{ flex: 1 }} />
              <select name="parent_id" defaultValue=""><option value="">{tr("Top level")}</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select>
              <button>{tr("Add")}</button>
            </form>
          </div>

          <div className="stack" style={{ alignContent: "start" }}>
            <div className="card">
              <h2>{tr("Categories")}</h2>
              <div className="row" style={{ marginBottom: 10 }}>
                {cats.map((c) => (
                  <form key={c.id} action={deleteCategory} className="row" style={{ gap: 2 }}>
                    <Hidden values={{ ...h, id: c.id }} />
                    <span className="chip cat" style={{ background: c.color }}>{c.name}</span>
                    <ConfirmButton className="link muted" message={tr("Delete category {name}? Tasks keep existing, just without a category.", { name: c.name })}>✕</ConfirmButton>
                  </form>
                ))}
              </div>
              <form action={addCategory} className="row"><Hidden values={h} />
                <input name="name" placeholder={tr("New category")} required /><input name="color" type="color" defaultValue="#1f7ae0" style={{ padding: 2, width: 44 }} /><button>{tr("Add")}</button></form>
            </div>
            <div className="card">
              <h2>{tr("Tags")}</h2>
              <div className="row" style={{ marginBottom: 10 }}>
                {tags.map((t) => (
                  <form key={t.id} action={deleteTag} className="row" style={{ gap: 2 }}>
                    <Hidden values={{ ...h, id: t.id }} /><span className="chip tag">#{t.name}</span>
                    <ConfirmButton className="link muted" message={tr("Delete tag #{name}?", { name: t.name })}>✕</ConfirmButton>
                  </form>
                ))}
                {tags.length === 0 && <span className="muted small">{tr("No tags yet. Tags are also created as you type #tag in a task.")}</span>}
              </div>
              <form action={addTag} className="row"><Hidden values={h} /><input name="name" placeholder={tr("New tag")} required /><button>{tr("Add")}</button></form>
            </div>
          </div>

          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <h2>{tr("Archive or delete")}</h2>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <form action={archiveProject}><Hidden values={h} /><button className="ghost">{p.archived ? tr("Restore project") : tr("Archive project")}</button></form>
              <form action={deleteProject} className="row"><Hidden values={h} />
                <label className="f"><span>{tr("Type the project name to delete everything in it")} · {tr("A backup copy is saved first, in the project-backups folder of the SiteAgent data.")}</span><input name="confirm" autoComplete="off" style={{ width: 300 }} /></label>
                <ConfirmButton className="danger" message={tr("Delete this project, its plans, tasks, photos and forms for good?")}>{tr("Delete project")}</ConfirmButton></form>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
