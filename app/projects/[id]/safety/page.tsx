import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { tradesOf } from "@/lib/records";
import { dmy, today } from "@/lib/fmt";
import { SAFETY_KINDS, SEVERITIES, optOf } from "@/lib/controls";
import { closeSafety, deleteSafety, saveSafety } from "@/app/actions/site-log";
import { AutoForm } from "@/app/ui/AutoForm";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Badge, OptBadge, Flash, Hidden, sv, type SP } from "@/app/ui/bits";

type Row = {
  id: number; number: number; entry_date: string; kind: string; severity: string | null; title: string; description: string | null; location: string | null; trade_id: number | null;
  trade: string | null; people: string | null; attendees: number | null; injury: boolean; lost_days: number; corrective_action: string | null; status: string; closed_on: string | null; by: string | null;
};

const dayDiff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

export default async function Safety({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const kind = sv(sp, "kind"), status = sv(sp, "status"), trade = Number(sv(sp, "trade")) || 0, search = sv(sp, "q");
  const conds = ["x.project_id = $1"]; const args: unknown[] = [p.id];
  const add = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (kind) conds.push(`x.kind = ${add(kind)}`);
  if (status === "open" || status === "closed") conds.push(`x.status = ${add(status)}`);
  if (trade) conds.push(`x.trade_id = ${add(trade)}`);
  if (search) { const s = add(`%${search}%`); conds.push(`(x.title ILIKE ${s} OR x.description ILIKE ${s} OR x.people ILIKE ${s})`); }
  const [rows, all, trades] = await Promise.all([
    q<Row>(
      `SELECT x.*, t.name || COALESCE(' · ' || t.company, '') AS trade, u.name AS by FROM safety_entries x LEFT JOIN trades t ON t.id = x.trade_id LEFT JOIN users u ON u.id = x.reported_by
       WHERE ${conds.join(" AND ")} ORDER BY x.entry_date DESC, x.number DESC`, args),
    q<{ entry_date: string; kind: string; status: string; lost_days: number; attendees: number | null }>("SELECT entry_date, kind, status, lost_days, attendees FROM safety_entries WHERE project_id = $1", [p.id]),
    tradesOf(p.id)]);
  const t0 = today();
  const since30 = (() => { const d = new Date(); d.setDate(d.getDate() - 30); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const isIncident = (k: string) => !!SAFETY_KINDS.find((s) => s.key === k)?.incident;
  const lastIncident = all.filter((e) => isIncident(e.kind)).map((e) => e.entry_date).sort().at(-1);
  const lastLost = all.filter((e) => e.lost_days > 0).map((e) => e.entry_date).sort().at(-1);
  const base = `/projects/${p.id}/safety`;
  const editId = Number(sv(sp, "edit")) || null;
  const editing = editId ? rows.find((r) => r.id === editId) ?? undefined : undefined;
  const showForm = canEdit && (sp.new === "1" || !!editing);
  const k0 = SAFETY_KINDS.find((k) => k.key === (editing?.kind ?? sv(sp, "newkind"))) ?? SAFETY_KINDS[2];

  return (
    <>
      <div className="page-head">
        <h1>Safety</h1><span className="muted">Incidents, near misses, inspections and toolbox talks</span>
        <div className="tabs"><Link href={base} className="on">Ledger</Link><Link href={`${base}/reports`}>Site safety reports</Link></div>
        {canEdit && <Link className="btn" href={`${base}?new=1`}>+ Log entry</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="kpis">
          <div className="kpi" style={{ "--c": lastIncident && dayDiff(lastIncident, t0) < 7 ? "#e5484d" : "#2ba24c" } as React.CSSProperties}>
            <span className="muted small">Days since last incident</span><b>{lastIncident ? dayDiff(lastIncident, t0) : "–"}</b>
            <span className="muted small">{lastIncident ? `on ${dmy(lastIncident)}` : all.length ? "none recorded" : "nothing logged yet"}</span></div>
          <div className="kpi" style={{ "--c": "#e8801f" } as React.CSSProperties}><span className="muted small">Days since lost time</span><b>{lastLost ? dayDiff(lastLost, t0) : "–"}</b><span className="muted small">{all.reduce((a, e) => a + e.lost_days, 0)} lost days in total</span></div>
          <div className="kpi" style={{ "--c": "#e5484d" } as React.CSSProperties}><span className="muted small">Open items</span><b>{all.filter((e) => e.status === "open").length}</b></div>
          <div className="kpi" style={{ "--c": "#f5a524" } as React.CSSProperties}><span className="muted small">Near misses, last 30 days</span><b>{all.filter((e) => e.kind === "near_miss" && e.entry_date >= since30).length}</b></div>
          <div className="kpi" style={{ "--c": "#2ba24c" } as React.CSSProperties}><span className="muted small">Toolbox talks, last 30 days</span><b>{all.filter((e) => e.kind === "toolbox_talk" && e.entry_date >= since30).length}</b></div>
        </div>
        <AutoForm className="filters">
          <input className="search" type="search" name="q" defaultValue={search} placeholder="Search entries" />
          <select name="kind" defaultValue={kind}><option value="">All types</option>{SAFETY_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
          <select name="status" defaultValue={status}><option value="">Open and closed</option><option value="open">Open only</option><option value="closed">Closed only</option></select>
          <select name="trade" defaultValue={trade || ""}><option value="">All trades</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
          {(sp.q || sp.kind || sp.status || sp.trade) && <Link className="btn ghost sm" href={base}>Clear</Link>}
        </AutoForm>
        {rows.length === 0 ? <div className="empty">Nothing logged. {canEdit && "Record incidents and near misses, and keep toolbox talks and inspections on file."}</div> : (
          <table className="t">
            <thead><tr><th>#</th><th>Date</th><th>Type</th><th>Entry</th><th>Severity</th><th>Trade</th><th>Location</th><th className="n">Lost days</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>SAF-{r.number}</td>
                  <td>{dmy(r.entry_date)}</td>
                  <td><OptBadge list={SAFETY_KINDS} k={r.kind} /></td>
                  <td style={{ minWidth: 280 }}>
                    <b>{r.title}</b>{r.injury && <span className="chip" style={{ marginLeft: 6, background: "#fde8e9", color: "#d6343a" }}>injury</span>}
                    {r.attendees != null && <span className="muted small"> · {r.attendees} attended</span>}
                    {r.description && <div className="small muted" style={{ maxWidth: 420 }}>{r.description}</div>}
                    {r.corrective_action && <div className="small"><b>Action:</b> {r.corrective_action}</div>}
                  </td>
                  <td>{r.severity ? <OptBadge list={SEVERITIES} k={r.severity} /> : ""}</td>
                  <td className="small">{r.trade}</td>
                  <td className="small">{r.location}</td>
                  <td className="n">{r.lost_days > 0 ? <b className="pos">{r.lost_days}</b> : ""}</td>
                  <td>{r.status === "open" ? <span className="chip" style={{ background: "#fdeccd", color: "#a35f00" }}>Open</span> : <span className="chip" style={{ background: "#dff3e5", color: "#1c7a37" }}>Closed{r.closed_on && ` ${dmy(r.closed_on)}`}</span>}</td>
                  <td className="n" style={{ whiteSpace: "nowrap" }}>
                    {canEdit && (
                      <span className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                        <form action={closeSafety}><Hidden values={{ project_id: p.id, id: r.id, reopen: r.status === "closed" ? "1" : "" }} /><button className="ghost sm">{r.status === "open" ? "Close" : "Reopen"}</button></form>
                        <Link className="btn ghost sm" href={`${base}?edit=${r.id}`}>Edit</Link>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showForm && (
        <div className="modal-bg">
          <div className="modal">
            <form action={saveSafety}>
              <Hidden values={{ project_id: p.id, id: editing?.id }} />
              <h2>{editing ? `Edit SAF-${editing.number}` : "Log a safety entry"}</h2>
              <div className="fields">
                <label className="f"><span>Type</span><select name="kind" defaultValue={k0.key}>{SAFETY_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
                <label className="f"><span>Date</span><input type="date" name="entry_date" required defaultValue={editing?.entry_date ?? today()} /></label>
                <label className="f wide"><span>Title</span><input name="title" required autoFocus defaultValue={editing?.title} placeholder="Unsecured scaffold board on the east side" /></label>
                <label className="f wide"><span>What happened / what was covered</span><textarea name="description" rows={3} defaultValue={editing?.description ?? ""} /></label>
                <label className="f"><span>Severity (incidents, hazards)</span>
                  <select name="severity" defaultValue={editing?.severity ?? ""}><option value="">Not applicable</option>{SEVERITIES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
                <label className="f"><span>Location</span><input name="location" defaultValue={editing?.location ?? ""} placeholder="First floor, east" /></label>
                <label className="f"><span>Trade involved</span>
                  <select name="trade_id" defaultValue={editing?.trade_id ?? ""}><option value="">None</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
                <label className="f"><span>People involved / attending</span><input name="people" defaultValue={editing?.people ?? ""} /></label>
                <label className="f"><span>Head count (talks, training)</span><input name="attendees" inputMode="numeric" defaultValue={editing?.attendees ?? ""} /></label>
                <label className="f"><span>Lost working days</span><input name="lost_days" inputMode="numeric" defaultValue={editing?.lost_days ?? 0} /></label>
                <label className="f wide"><span>Corrective action</span><textarea name="corrective_action" rows={2} defaultValue={editing?.corrective_action ?? ""} /></label>
                <label className="row" style={{ gap: 6 }}><input type="checkbox" name="injury" defaultChecked={editing?.injury} /> Someone was injured</label>
                <label className="row" style={{ gap: 6 }}><input type="checkbox" name="follow_up" defaultChecked={editing ? editing.status === "open" : k0.follow} /> Needs follow-up (stays open until closed)</label>
              </div>
              <p className="muted small" style={{ margin: "10px 0 0" }}>Tip: for toolbox talks, inspections and training, untick follow-up so they go straight into the ledger as closed.</p>
              <div className="row" style={{ marginTop: 14 }}><button>Save entry</button><Link className="btn ghost" href={base}>Cancel</Link></div>
            </form>
            {editing && (
              <form action={deleteSafety} style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <Hidden values={{ project_id: p.id, id: editing.id }} />
                <ConfirmButton className="link muted small" message="Delete this safety entry? It is a legal record, so make sure that is what you want.">Delete this entry</ConfirmButton>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
