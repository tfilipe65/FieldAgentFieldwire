import { STATUSES } from "@/lib/status";
import type { Cat, Loc } from "@/lib/queries";
import { getT } from "@/lib/i18n/server";
import { q } from "@/lib/db";
import { buildTree } from "@/lib/schedule";

export type TaskFormValues = {
  title?: string; description?: string | null; status?: string; category_id?: number | null; assignee_id?: number | null;
  location_id?: number | null; start_date?: string | null; end_date?: string | null; manpower?: number | null; cost?: number | null;
  tags?: string[]; watchers?: number[]; schedule_item_id?: number | null;
};

export async function TaskFields({ v = {}, cats, locs, people, full, newTask, projectId }: {
  projectId?: number; v?: TaskFormValues; cats: Cat[]; locs: Loc[]; people: { id: number; name: string }[]; full?: boolean; newTask?: boolean;
}) {
  const { t: tr } = await getT();
  // the schedule activities this task can belong to (the Schedule chart shows the task under its activity)
  const acts = projectId ? buildTree(await q("SELECT id, parent_id, sort_order, name, start_date, finish_date, percent_complete, milestone, resource, notes FROM schedule_items WHERE project_id = $1", [projectId])) : [];
  return (
    <div className="fields">
      <label className="f wide">
        <span>{tr("Task name *")}{newTask && <span className="muted" style={{ fontWeight: 400 }}> — {tr("tip: type #tag to tag it or @name to assign it")}</span>}</span>
        <input name="title" required autoFocus={newTask} defaultValue={v.title} />
      </label>
      {newTask && (
        <label className="f"><span>{tr("Status")}</span>
          <select name="status" defaultValue={v.status ?? "p2"}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{tr(s.label)}</option>)}</select></label>
      )}
      <label className="f"><span>{tr("Category")}</span>
        <select name="category_id" defaultValue={v.category_id ?? ""}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}</select></label>
      <label className="f"><span>{tr("Assigned to")}</span>
        <select name="assignee_id" defaultValue={v.assignee_id ?? ""}><option value="">{tr("Unassigned")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="f"><span>{tr("Location")}</span>
        <select name="location_id" defaultValue={v.location_id ?? ""}><option value="">—</option>
          {locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select></label>
      {acts.length > 0 && <label className="f wide"><span>{tr("Schedule activity")}</span>
        <select name="schedule_item_id" defaultValue={v.schedule_item_id ?? ""}><option value="">— {tr("not linked")}</option>{acts.filter((a) => !a.milestone).map((a) => <option key={a.id} value={a.id}>{"  ".repeat(a.level)}{a.wbs} {a.name}</option>)}</select></label>}
      <label className="f"><span>{tr("Start date")}</span><input type="date" name="start_date" defaultValue={v.start_date ?? ""} /></label>
      <label className="f"><span>{tr("Due date")}</span><input type="date" name="end_date" defaultValue={v.end_date ?? ""} /></label>
      <label className="f"><span>{tr("Tags (separate with commas)")}</span><input name="tags" defaultValue={(v.tags ?? []).join(", ")} placeholder={tr("urgent, rework")} /></label>
      {full && (
        <>
          <label className="f"><span>{tr("Manpower (people)")}</span><input type="number" step="any" min="0" name="manpower" defaultValue={v.manpower ?? ""} /></label>
          <label className="f"><span>{tr("Cost")}</span><input type="number" step="any" min="0" name="cost" defaultValue={v.cost ?? ""} /></label>
          <fieldset className="wide" style={{ gridColumn: "1 / -1", border: "1px solid var(--line)", borderRadius: 6, padding: "6px 12px 10px", margin: 0 }}>
            <legend className="small muted" style={{ fontWeight: 600 }}>{tr("Watchers (get the updates on this task)")}</legend>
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
      <label className="f wide"><span>{tr("Description")}</span><textarea name="description" rows={full ? 5 : 3} defaultValue={v.description ?? ""} /></label>
    </div>
  );
}
