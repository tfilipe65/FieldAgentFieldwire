import { STATUSES } from "@/lib/status";
import type { Cat, Loc } from "@/lib/queries";

export type TaskFormValues = {
  title?: string; description?: string | null; status?: string; category_id?: number | null; assignee_id?: number | null;
  location_id?: number | null; start_date?: string | null; end_date?: string | null; manpower?: number | null; cost?: number | null;
  tags?: string[]; watchers?: number[];
};

export function TaskFields({ v = {}, cats, locs, people, full, newTask }: {
  v?: TaskFormValues; cats: Cat[]; locs: Loc[]; people: { id: number; name: string }[]; full?: boolean; newTask?: boolean;
}) {
  return (
    <div className="fields">
      <label className="f wide">
        <span>Task name *{newTask && <span className="muted" style={{ fontWeight: 400 }}> — tip: type #tag to tag it or @name to assign it</span>}</span>
        <input name="title" required autoFocus={newTask} defaultValue={v.title} />
      </label>
      {newTask && (
        <label className="f"><span>Status</span>
          <select name="status" defaultValue={v.status ?? "p2"}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
      )}
      <label className="f"><span>Category</span>
        <select name="category_id" defaultValue={v.category_id ?? ""}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="f"><span>Assigned to</span>
        <select name="assignee_id" defaultValue={v.assignee_id ?? ""}><option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="f"><span>Location</span>
        <select name="location_id" defaultValue={v.location_id ?? ""}><option value="">—</option>
          {locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select></label>
      <label className="f"><span>Start date</span><input type="date" name="start_date" defaultValue={v.start_date ?? ""} /></label>
      <label className="f"><span>Due date</span><input type="date" name="end_date" defaultValue={v.end_date ?? ""} /></label>
      <label className="f"><span>Tags (separate with commas)</span><input name="tags" defaultValue={(v.tags ?? []).join(", ")} placeholder="urgent, rework" /></label>
      {full && (
        <>
          <label className="f"><span>Manpower (people)</span><input type="number" step="any" min="0" name="manpower" defaultValue={v.manpower ?? ""} /></label>
          <label className="f"><span>Cost</span><input type="number" step="any" min="0" name="cost" defaultValue={v.cost ?? ""} /></label>
          <fieldset className="wide" style={{ gridColumn: "1 / -1", border: "1px solid var(--line)", borderRadius: 6, padding: "6px 12px 10px", margin: 0 }}>
            <legend className="small muted" style={{ fontWeight: 600 }}>Watchers (get the updates on this task)</legend>
            <div className="row">
              {people.map((p) => (
                <label key={p.id} className="row" style={{ gap: 4 }}>
                  <input type="checkbox" name="watchers" value={p.id} defaultChecked={v.watchers?.includes(p.id)} /> {p.name}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <label className="f wide"><span>Description</span><textarea name="description" rows={full ? 5 : 3} defaultValue={v.description ?? ""} /></label>
    </div>
  );
}
