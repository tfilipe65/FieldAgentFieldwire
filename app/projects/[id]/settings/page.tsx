import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { categories, locations, tagsOf } from "@/lib/queries";
import { STATUSES } from "@/lib/status";
import { archiveProject, deleteProject, saveProject } from "@/app/actions/projects";
import { addCategory, addLocation, addTag, deleteCategory, deleteLocation, deleteTag, renameLocation } from "@/app/actions/settings";
import { Flash, Hidden, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";

export default async function Settings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, isAdmin } = await projectPage(id);
  if (!isAdmin) notFound();
  const [locs, cats, tags] = await Promise.all([locations(p.id), categories(p.id), tagsOf(p.id)]);
  const h = { project_id: p.id };
  return (
    <>
      <div className="page-head"><h1>Project settings</h1></div>
      <div className="main">
        <Flash sp={sp} />
        <div className="grid c2">
          <form action={saveProject} className="card">
            <Hidden values={h} />
            <h2>Project details</h2>
            <div className="fields">
              <label className="f wide"><span>Name</span><input name="name" defaultValue={p.name} required /></label>
              <label className="f"><span>Code</span><input name="code" defaultValue={p.code ?? ""} /></label>
              <label className="f"><span>Address</span><input name="address" defaultValue={p.address ?? ""} /></label>
              <label className="f wide"><span>Description</span><textarea name="description" rows={3} defaultValue={p.description ?? ""} /></label>
            </div>
            <div style={{ marginTop: 12 }}><button>Save</button></div>
          </form>

          <div className="card">
            <h2>Task statuses</h2>
            <p className="muted small" style={{ marginTop: 0 }}>The same five statuses Fieldwire starts every project with. (Custom status names are not supported yet.)</p>
            <div className="row">{STATUSES.map((s) => <span key={s.key} className="status" style={{ borderColor: s.color, color: s.color }}><i style={{ background: s.color }} />{s.label}</span>)}</div>
          </div>

          <div className="card">
            <h2>Locations</h2>
            <p className="muted small" style={{ marginTop: 0 }}>Building, floor, room: the hierarchy tasks are filed under.</p>
            {locs.map((l) => (
              <div key={l.id} className="check" style={{ paddingLeft: l.depth * 20 }}>
                <form action={renameLocation} className="row grow" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <Hidden values={{ ...h, id: l.id }} /><input name="name" defaultValue={l.name} style={{ flex: 1, border: "1px solid transparent", background: "transparent" }} />
                  <button className="ghost sm">Rename</button>
                </form>
                <form action={deleteLocation}><Hidden values={{ ...h, id: l.id }} /><ConfirmButton className="link muted" message={`Delete ${l.name} and everything inside it?`}>✕</ConfirmButton></form>
              </div>
            ))}
            <form action={addLocation} className="row" style={{ marginTop: 10 }}>
              <Hidden values={h} />
              <input name="name" placeholder="New location" required style={{ flex: 1 }} />
              <select name="parent_id" defaultValue=""><option value="">Top level</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select>
              <button>Add</button>
            </form>
          </div>

          <div className="stack" style={{ alignContent: "start" }}>
            <div className="card">
              <h2>Categories</h2>
              <div className="row" style={{ marginBottom: 10 }}>
                {cats.map((c) => (
                  <form key={c.id} action={deleteCategory} className="row" style={{ gap: 2 }}>
                    <Hidden values={{ ...h, id: c.id }} />
                    <span className="chip cat" style={{ background: c.color }}>{c.name}</span>
                    <ConfirmButton className="link muted" message={`Delete category ${c.name}? Tasks keep existing, just without a category.`}>✕</ConfirmButton>
                  </form>
                ))}
              </div>
              <form action={addCategory} className="row"><Hidden values={h} />
                <input name="name" placeholder="New category" required /><input name="color" type="color" defaultValue="#1f7ae0" style={{ padding: 2, width: 44 }} /><button>Add</button></form>
            </div>
            <div className="card">
              <h2>Tags</h2>
              <div className="row" style={{ marginBottom: 10 }}>
                {tags.map((t) => (
                  <form key={t.id} action={deleteTag} className="row" style={{ gap: 2 }}>
                    <Hidden values={{ ...h, id: t.id }} /><span className="chip tag">#{t.name}</span>
                    <ConfirmButton className="link muted" message={`Delete tag #${t.name}?`}>✕</ConfirmButton>
                  </form>
                ))}
                {tags.length === 0 && <span className="muted small">No tags yet. Tags are also created as you type #tag in a task.</span>}
              </div>
              <form action={addTag} className="row"><Hidden values={h} /><input name="name" placeholder="New tag" required /><button>Add</button></form>
            </div>
          </div>

          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <h2>Archive or delete</h2>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <form action={archiveProject}><Hidden values={h} /><button className="ghost">{p.archived ? "Restore project" : "Archive project"}</button></form>
              <form action={deleteProject} className="row"><Hidden values={h} />
                <label className="f"><span>Type the project name to delete everything in it</span><input name="confirm" autoComplete="off" style={{ width: 300 }} /></label>
                <ConfirmButton className="danger" message="Delete this project, its plans, tasks, photos and forms for good?">Delete project</ConfirmButton></form>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
