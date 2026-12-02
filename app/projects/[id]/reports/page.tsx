import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { assignable, categories, locations, tagsOf } from "@/lib/queries";
import { STATUSES } from "@/lib/status";

export default async function Reports({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { p } = await projectPage(id);
  const [cats, locs, people, tags] = await Promise.all([categories(p.id), locations(p.id), assignable(p.id), tagsOf(p.id)]);
  const base = `/projects/${p.id}/reports`;
  return (
    <>
      <div className="page-head"><h1>Reports</h1><span className="muted">Choose what to include, then print or save as PDF, or download a spreadsheet</span></div>
      <div className="main" style={{ maxWidth: 900 }}>
        <form action={`${base}/view`} className="stack">
          <div className="card">
            <h2>1. Report type</h2>
            <div className="row">
              <label className="row"><input type="radio" name="type" value="tasks" defaultChecked /> Task report <span className="muted small">(one block per task)</span></label>
              <label className="row"><input type="radio" name="type" value="list" /> Task list <span className="muted small">(compact table)</span></label>
              <label className="row"><input type="radio" name="type" value="summary" /> Status summary</label>
              <label className="row"><input type="radio" name="type" value="photos" /> Photo report</label>
            </div>
          </div>
          <div className="card">
            <h2>2. Which tasks</h2>
            <div className="fields">
              <label className="f"><span>Status</span><select name="status" defaultValue="all"><option value="all">All statuses</option><option value="open">Open (P1 P2 P3)</option>{STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
              <label className="f"><span>Category</span><select name="category" defaultValue=""><option value="">All</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="f"><span>Assigned to</span><select name="assignee" defaultValue=""><option value="">Anyone</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label className="f"><span>Location</span><select name="location" defaultValue=""><option value="">All</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select></label>
              <label className="f"><span>Tag</span><select name="tag" defaultValue=""><option value="">All</option>{tags.map((t) => <option key={t.id} value={t.id}>#{t.name}</option>)}</select></label>
              <label className="f"><span>Due</span><select name="due" defaultValue=""><option value="">Any</option><option value="overdue">Overdue only</option></select></label>
            </div>
          </div>
          <div className="card">
            <h2>3. Include in the task report</h2>
            <div className="row">
              {[["description", "Description"], ["checklist", "Checklist"], ["messages", "Messages"], ["photos", "Photos"]].map(([k, l]) => (
                <label key={k} className="row"><input type="checkbox" name="inc" value={k} defaultChecked={k !== "messages"} /> {l}</label>
              ))}
            </div>
          </div>
          <div className="row">
            <button>Open report</button>
            <button className="ghost" formAction={`${base}/csv`}>Download spreadsheet (CSV)</button>
            <Link className="btn ghost" href={`/projects/${p.id}`}>Cancel</Link>
          </div>
        </form>
      </div>
    </>
  );
}
