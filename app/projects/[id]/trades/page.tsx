import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { CHANGE_AMOUNT } from "@/lib/records";
import { dmy, today } from "@/lib/fmt";
import { eur } from "@/lib/controls";
import { addCommonTrades, deleteTrade, saveTrade } from "@/app/actions/trades";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Flash, Hidden, type SP } from "@/app/ui/bits";

type Row = {
  id: number; name: string; company: string | null; contact: string | null; phone: string | null; email: string | null; licence_no: string | null;
  insurance_expiry: string | null; active: boolean; notes: string | null; rfis: number; subs: number; chg_open: number; chg_value: number; safety: number;
};

export default async function Trades({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const rows = await q<Row>(
    `SELECT t.*,
       (SELECT count(*)::int FROM rfis r WHERE r.trade_id = t.id AND r.status = 'open') AS rfis,
       (SELECT count(*)::int FROM submittals s WHERE s.trade_id = t.id AND s.status IN ('draft','open','in_review','revise')) AS subs,
       (SELECT count(*)::int FROM changes c WHERE c.trade_id = t.id AND c.status IN ('draft','pending')) AS chg_open,
       (SELECT COALESCE(SUM(${CHANGE_AMOUNT}), 0) FROM changes c WHERE c.trade_id = t.id AND c.status = 'approved') AS chg_value,
       (SELECT count(*)::int FROM safety_entries x WHERE x.trade_id = t.id AND x.status = 'open') AS safety
     FROM trades t WHERE t.project_id = $1 ORDER BY t.active DESC, t.name, t.company`, [p.id]);
  const base = `/projects/${p.id}/trades`;
  const editId = Number(typeof sp.edit === "string" ? sp.edit : 0) || null;
  const editing = editId ? rows.find((r) => r.id === editId) : undefined;
  const showForm = canEdit && (sp.new === "1" || !!editing);
  const t0 = today();
  const soon = new Date(); soon.setDate(soon.getDate() + 30);
  const soonIso = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, "0")}-${String(soon.getDate()).padStart(2, "0")}`;
  const expired = (d: string | null) => !!d && d < t0;
  const expiring = (d: string | null) => !!d && d >= t0 && d <= soonIso;
  const link = (what: string, tid: number, n: number) => (n > 0 ? <Link href={`/projects/${p.id}/${what}?trade=${tid}`}>{n}</Link> : <span className="muted">0</span>);

  return (
    <>
      <div className="page-head">
        <h1>Trades</h1><span className="muted">Who is doing what on this job</span>
        {canEdit && <Link className="btn" href={`${base}?new=1`} style={{ marginLeft: "auto" }}>+ Add trade</Link>}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        {rows.length === 0 ? (
          <div className="empty">
            <p>No trades yet. Add the subcontractors and suppliers working on this project, so RFIs, submittals, changes and safety entries can point at them.</p>
            {canEdit && <form action={addCommonTrades}><Hidden values={{ project_id: p.id }} /><button className="ghost">Start with the common trades</button></form>}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}><table className="t">
            <thead><tr><th>Trade</th><th>Company</th><th>Contact</th><th>Licence</th><th>Insurance until</th><th className="n" title="Open RFIs">RFIs</th><th className="n" title="Open submittals">Subm.</th><th className="n" title="Open change events">Changes</th><th className="n" title="Approved change orders">Approved</th><th className="n" title="Open safety items">Safety</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={r.active ? undefined : { opacity: 0.55 }}>
                  <td><Link href={`${base}/${r.id}`}><b>{r.name}</b></Link>{!r.active && <span className="chip" style={{ marginLeft: 6 }}>inactive</span>}</td>
                  <td>{r.company}</td>
                  <td className="small">{r.contact}{r.contact && (r.phone || r.email) && <br />}{r.phone}{r.phone && r.email && " · "}{r.email && <a href={`mailto:${r.email}`}>{r.email}</a>}</td>
                  <td>{r.licence_no}</td>
                  <td className={expired(r.insurance_expiry) ? "overdue" : ""} style={expiring(r.insurance_expiry) ? { color: "#b87400", fontWeight: 600 } : undefined}>
                    {dmy(r.insurance_expiry)}{expired(r.insurance_expiry) && " (expired)"}{expiring(r.insurance_expiry) && " (soon)"}
                  </td>
                  <td className="n">{link("rfis", r.id, r.rfis)}</td>
                  <td className="n">{link("submittals", r.id, r.subs)}</td>
                  <td className="n">{link("changes", r.id, r.chg_open)}</td>
                  <td className="n">{r.chg_value ? eur(r.chg_value) : <span className="muted">—</span>}</td>
                  <td className="n">{link("safety", r.id, r.safety)}</td>
                  <td className="n">{canEdit && <Link className="btn ghost sm" href={`${base}?edit=${r.id}`}>Edit</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>

      {showForm && (
        <div className="modal-bg">
          <div className="modal narrow">
            <form action={saveTrade}>
              <Hidden values={{ project_id: p.id, id: editing?.id }} />
              <h2>{editing ? "Edit trade" : "Add trade"}</h2>
              <div className="fields">
                <label className="f"><span>Trade</span><input name="name" required autoFocus defaultValue={editing?.name} placeholder="Electrical" /></label>
                <label className="f"><span>Company</span><input name="company" defaultValue={editing?.company ?? ""} /></label>
                <label className="f"><span>Contact person</span><input name="contact" defaultValue={editing?.contact ?? ""} /></label>
                <label className="f"><span>Phone</span><input name="phone" defaultValue={editing?.phone ?? ""} /></label>
                <label className="f"><span>E-mail</span><input name="email" type="email" defaultValue={editing?.email ?? ""} /></label>
                <label className="f"><span>Licence / alvará no.</span><input name="licence_no" defaultValue={editing?.licence_no ?? ""} /></label>
                <label className="f"><span>Insurance valid until</span><input type="date" name="insurance_expiry" defaultValue={editing?.insurance_expiry ?? ""} /></label>
                <label className="f wide"><span>Notes</span><textarea name="notes" rows={2} defaultValue={editing?.notes ?? ""} /></label>
                <label className="row wide" style={{ gap: 6 }}><input type="checkbox" name="active" defaultChecked={editing ? editing.active : true} /> Working on this project</label>
              </div>
              <div className="row" style={{ marginTop: 14 }}><button>Save</button><Link className="btn ghost" href={base}>Cancel</Link></div>
            </form>
            {editing && (
              <form action={deleteTrade} style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <Hidden values={{ project_id: p.id, id: editing.id }} />
                <ConfirmButton className="link muted small" message="Delete this trade? RFIs and other records that used it keep working, they just lose the trade.">Delete this trade</ConfirmButton>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
