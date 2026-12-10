import { maxUploadMb } from "@/lib/storage";
import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { assignable, categories, locations, taskFiles, taskRows } from "@/lib/queries";
import { STATUSES } from "@/lib/status";
import { ago, dmy, dt, kb } from "@/lib/fmt";
import { addCheck, deleteCheck, deleteMessage, deleteTask, postMessage, relateTask, removePin, saveTask, setTaskStatus, toggleCheck, unrelateTask, uploadTaskFiles } from "@/app/actions/tasks";
import { Avatar, Flash, Hidden, StatusBadge, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { getT } from "@/lib/i18n/server";
import { TaskFields } from "../TaskFields";

const TABS = [
  { k: "info", l: "Details" }, { k: "checklist", l: "Checklist" }, { k: "messages", l: "Messages" },
  { k: "photos", l: "Photos & files" }, { k: "related", l: "Related" }, { k: "activity", l: "Activity" },
];

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string; taskId: string }>; searchParams: Promise<SP> }) {
  const { id, taskId } = await params;
  const sp = await searchParams;
  const { u, p, canEdit, role } = await projectPage(id);
  const { t: tr, tag } = await getT();
  const [t] = await taskRows("t.id = $1 AND t.project_id = $2", [Number(taskId), p.id]);
  if (!t) notFound();
  const tab = TABS.some((x) => x.k === sv(sp, "tab")) ? sv(sp, "tab") : "info";
  const base = `/projects/${p.id}/tasks`;
  const [cats, locs, people] = await Promise.all([categories(p.id), locations(p.id), assignable(p.id)]);
  const watchers = (await q<{ user_id: number }>("SELECT user_id FROM task_watchers WHERE task_id = $1", [t.id])).map((w) => w.user_id);
  const sheet = t.sheet_id ? await q1<{ id: number; number: string; title: string }>("SELECT id, number, title FROM plan_sheets WHERE id = $1", [t.sheet_id]) : null;
  const loc = locs.find((l) => l.id === t.location_id);
  const hidden = <Hidden values={{ project_id: p.id, id: t.id }} />;

  return (
    <>
      <div className="page-head">
        <Link href={base} className="btn ghost sm">‹ {tr("Tasks")}</Link>
        <h1><span className="muted">#{t.number}</span> {t.title}</h1>
        <StatusBadge s={t.status} />
        {canEdit && (
          <form action={deleteTask} className="noprint" style={{ marginLeft: "auto" }}>
            {hidden}<ConfirmButton className="ghost sm" message={tr("Delete this task, its messages and photos?")}>{tr("Delete task")}</ConfirmButton>
          </form>
        )}
      </div>
      <div className="main" style={{ maxWidth: 1100 }}>
        <Flash sp={sp} />
        <div className="card row" style={{ marginBottom: 14, justifyContent: "space-between" }}>
          <div className="status-seg">
            {STATUSES.map((s) => (
              <form key={s.key} action={setTaskStatus}>
                {hidden}<input type="hidden" name="status" value={s.key} />
                <button disabled={!canEdit} className={t.status === s.key ? "on" : ""} style={{ "--c": s.color } as React.CSSProperties}>{tr(s.label)}</button>
              </form>
            ))}
          </div>
          <div className="muted small">
            {t.assignee ? <><Avatar name={t.assignee} /> {t.assignee} · </> : `${tr("Unassigned")} · `}
            {t.end_date ? tr("due {date}", { date: dmy(t.end_date) }) : tr("no due date")}
            {loc && <> · {loc.path}</>}
          </div>
        </div>

        <div className="tabs" style={{ marginBottom: 14, borderBottom: "1px solid var(--line)" }}>
          {TABS.map((x) => <Link key={x.k} href={`${base}/${t.id}?tab=${x.k}`} className={tab === x.k ? "on" : ""}>{tr(x.l)}</Link>)}
        </div>

        {tab === "info" && (
          <div className="grid c2">
            <form action={saveTask} className="card">
              {hidden}
              <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <TaskFields full projectId={p.id} cats={cats} locs={locs} people={people}
                  v={{ title: t.title, description: t.description, category_id: t.category_id, assignee_id: t.assignee_id, location_id: t.location_id, start_date: t.start_date,
                    end_date: t.end_date, schedule_item_id: t.schedule_item_id, manpower: t.manpower, cost: t.cost, tags: t.tags ?? [], watchers }} />
                {canEdit && <div style={{ marginTop: 14 }}><button>{tr("Save changes")}</button></div>}
              </fieldset>
            </form>
            <div className="stack" style={{ alignContent: "start" }}>
              <div className="card">
                <h2>{tr("Plan")}</h2>
                {sheet ? (
                  <div className="stack">
                    <div><b>{sheet.number}</b> {sheet.title}</div>
                    <div className="row">
                      <Link className="btn sm" href={`/projects/${p.id}/plans/${sheet.id}?task=${t.id}`}>{tr("Show on plan")}</Link>
                      {canEdit && <form action={removePin}>{hidden}<button className="ghost sm">{tr("Remove pin")}</button></form>}
                    </div>
                  </div>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>{tr("Not pinned on a plan. Open a plan and click")} <b>{tr("Add task")}</b> {tr("to drop a pin.")}</p>
                )}
              </div>
              <div className="card">
                <h2>{tr("Summary")}</h2>
                <dl className="kv" style={{ margin: 0 }}>
                  <dt>{tr("Created")}</dt><dd>{dt(t.created_at)}</dd>
                  <dt>{tr("Updated")}</dt><dd>{ago(t.updated_at, tr)}</dd>
                  {t.completed_at && <><dt>{tr("Completed")}</dt><dd>{dt(t.completed_at)}</dd></>}
                  <dt>{tr("Checklist")}</dt><dd>{t.checks ? tr("{done} of {total} done", { done: t.checks_done, total: t.checks }) : "—"}</dd>
                  <dt>{tr("Manpower")}</dt><dd>{t.manpower ?? "—"}</dd>
                  <dt>{tr("Cost")}</dt><dd>{t.cost != null ? t.cost.toLocaleString(tag, { style: "currency", currency: "EUR" }) : "—"}</dd>
                </dl>
              </div>
            </div>
          </div>
        )}

        {tab === "checklist" && <Checklist taskId={t.id} projectId={p.id} canEdit={canEdit} />}
        {tab === "messages" && <Messages taskId={t.id} projectId={p.id} meId={u.uid} isAdmin={role === "admin"} />}
        {tab === "photos" && <Photos taskId={t.id} projectId={p.id} canEdit={canEdit} />}
        {tab === "related" && <Related taskId={t.id} projectId={p.id} canEdit={canEdit} base={base} />}
        {tab === "activity" && <Activity taskId={t.id} />}
      </div>
    </>
  );
}

async function Checklist({ taskId, projectId, canEdit }: { taskId: number; projectId: number; canEdit: boolean }) {
  const { t: tr } = await getT();
  const items = await q<{ id: number; text: string; done: boolean }>("SELECT id, text, done FROM task_checks WHERE task_id = $1 ORDER BY sort, id", [taskId]);
  const done = items.filter((i) => i.done).length;
  const h = { project_id: projectId, task_id: taskId };
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>{tr("Checklist")} {items.length > 0 && <span className="muted">{done}/{items.length}</span>}</h2>
      {items.length > 0 && <div className="progress" style={{ marginBottom: 8 }}><div style={{ width: `${(done / items.length) * 100}%` }} /></div>}
      {items.map((i) => (
        <div key={i.id} className={`check${i.done ? " done" : ""}`}>
          <form action={toggleCheck}><Hidden values={{ ...h, id: i.id }} />
            <button className="link" style={{ color: "inherit", textAlign: "left" }} disabled={!canEdit}>{i.done ? "☑" : "☐"} <span>{i.text}</span></button></form>
          {canEdit && <form action={deleteCheck} style={{ marginLeft: "auto" }}><Hidden values={{ ...h, id: i.id }} /><button className="link muted">✕</button></form>}
        </div>
      ))}
      {items.length === 0 && <p className="muted">{tr("No checklist items yet.")}</p>}
      {canEdit && (
        <form action={addCheck} className="row" style={{ marginTop: 12 }}>
          <Hidden values={h} /><input name="text" placeholder={tr("Add a checklist item")} style={{ flex: 1 }} required /><button>{tr("Add")}</button>
        </form>
      )}
    </div>
  );
}

async function Messages({ taskId, projectId, meId, isAdmin }: { taskId: number; projectId: number; meId: number; isAdmin: boolean }) {
  const { t: tr } = await getT();
  const msgs = await q<{ id: number; body: string; created_at: string; user_id: number | null; name: string | null }>(
    "SELECT m.id, m.body, m.created_at, m.user_id, u.name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.task_id = $1 ORDER BY m.created_at, m.id", [taskId]);
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h2>{tr("Messages")}</h2>
      <div className="msgs">
        {msgs.map((m) => (
          <div key={m.id} className="msg-item">
            <Avatar name={m.name} lg />
            <div className="bubble">
              <div className="who">{m.name ?? tr("Deleted user")} · {dt(m.created_at)}
                {(m.user_id === meId || isAdmin) && (
                  <form action={deleteMessage} style={{ display: "inline" }}><Hidden values={{ project_id: projectId, id: m.id, back: `/projects/${projectId}/tasks/${taskId}?tab=messages` }} />
                    {" "}<button className="link muted small">{tr("delete")}</button></form>
                )}
              </div>
              {m.body}
            </div>
          </div>
        ))}
        {msgs.length === 0 && <p className="muted" style={{ margin: 0 }}>{tr("No messages yet.")}</p>}
      </div>
      <form action={postMessage} className="row" style={{ marginTop: 14, alignItems: "flex-start" }}>
        <Hidden values={{ project_id: projectId, task_id: taskId }} />
        <textarea name="body" rows={2} placeholder={tr("Write a message")} required style={{ flex: 1 }} /><button>{tr("Send")}</button>
      </form>
    </div>
  );
}

async function Photos({ taskId, projectId, canEdit }: { taskId: number; projectId: number; canEdit: boolean }) {
  const { t: tr } = await getT();
  const files = await taskFiles(taskId);
  const pics = files.filter((f) => f.mime.startsWith("image/"));
  const others = files.filter((f) => !f.mime.startsWith("image/"));
  return (
    <div className="card">
      <h2>{tr("Photos & files")}</h2>
      {canEdit && (
        <form action={uploadTaskFiles} className="dropzone" style={{ marginBottom: 14 }}>
          <Hidden values={{ project_id: projectId, task_id: taskId }} />
          <input type="file" name="file" multiple required />
          <button>{tr("Upload")}</button><span className="muted small">{tr("Up to {mb} MB per file", { mb: maxUploadMb() })}</span>
        </form>
      )}
      {pics.length > 0 && <div className="gallery" style={{ marginBottom: 14 }}>
        {pics.map((f) => (
          <figure key={f.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <a href={`/files/${f.id}`} target="_blank"><img src={`/files/${f.id}`} alt={f.name} loading="lazy" /></a>
            <figcaption>{f.name}<div className="muted">{dmy(f.taken_on)} · {f.uploaded_by_name}</div></figcaption>
          </figure>
        ))}
      </div>}
      {others.map((f) => <div key={f.id} style={{ marginBottom: 6 }}><a className="filechip" href={`/files/${f.id}?download=1`}>📎 {f.original_name} <span className="muted">{kb(f.bytes)}</span></a></div>)}
      {files.length === 0 && <p className="muted" style={{ margin: 0 }}>{tr("No photos or files yet.")}</p>}
    </div>
  );
}

async function Related({ taskId, projectId, canEdit, base }: { taskId: number; projectId: number; canEdit: boolean; base: string }) {
  const { t: tr } = await getT();
  const rel = await q<{ id: number; number: number; title: string; status: string }>(
    `SELECT t.id, t.number, t.title, t.status FROM task_relations r JOIN tasks t ON t.id = r.related_id WHERE r.task_id = $1 ORDER BY t.number`, [taskId]);
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>{tr("Related tasks")}</h2>
      {rel.map((r) => (
        <div key={r.id} className="check">
          <Link href={`${base}/${r.id}`} style={{ textDecoration: "none" }}><span className="muted">#{r.number}</span> {r.title}</Link>
          <StatusBadge s={r.status} />
          {canEdit && <form action={unrelateTask} style={{ marginLeft: "auto" }}><Hidden values={{ project_id: projectId, task_id: taskId, related_id: r.id }} /><button className="link muted">✕</button></form>}
        </div>
      ))}
      {rel.length === 0 && <p className="muted">{tr("Nothing related yet.")}</p>}
      {canEdit && (
        <form action={relateTask} className="row" style={{ marginTop: 12 }}>
          <Hidden values={{ project_id: projectId, task_id: taskId }} />
          <input name="number" type="number" min="1" placeholder={tr("Task number, e.g. 3")} required style={{ width: 200 }} /><button>{tr("Link task")}</button>
        </form>
      )}
    </div>
  );
}

async function Activity({ taskId }: { taskId: number }) {
  const { t: tr } = await getT();
  // the detail of a few system lines is stored in English: translate it for the reader
  const detailOf = (action: string, d: string) => {
    if (action === "status") return tr(d);
    const n = action === "photos" && d.endsWith(" file(s) added") ? parseInt(d, 10) : NaN;
    return Number.isNaN(n) ? d : tr("{n} file(s) added", { n });
  };
  const rows = await q<{ id: number; action: string; detail: string | null; at: string; name: string | null }>(
    "SELECT a.id, a.action, a.detail, a.at, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.entity = 'task' AND a.entity_id = $1 ORDER BY a.at DESC, a.id DESC", [taskId]);
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h2>{tr("Activity")}</h2>
      <div className="feed">
        {rows.map((r) => <div key={r.id}><Avatar name={r.name} /><div><b>{r.name ?? tr("System")}</b> {tr(r.action)}{r.detail && <> — {detailOf(r.action, r.detail)}</>}<div className="muted small">{dt(r.at)}</div></div></div>)}
        {rows.length === 0 && <p className="muted" style={{ margin: 0 }}>{tr("No activity recorded yet.")}</p>}
      </div>
    </div>
  );
}
