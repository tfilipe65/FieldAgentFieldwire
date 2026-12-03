import Link from "next/link";
import { projectPage } from "@/lib/auth";
import { q } from "@/lib/db";
import { dmy, iso, today } from "@/lib/fmt";
import { IMPACTS, WEATHER, WEATHER_SOURCES, optOf, sourceUrl } from "@/lib/controls";
import { deleteWeather, saveWeather } from "@/app/actions/site-log";
import { Badge, OptBadge, Flash, Hidden, sv, type SP } from "@/app/ui/bits";
import { ConfirmButton } from "@/app/ui/Confirm";
import { DateField } from "./DateField";

type Row = { id: number; log_date: string; conditions: string; temp_high: number | null; temp_low: number | null; wind_kph: number | null; rain_mm: number | null; work_impact: string; hours_lost: number; notes: string | null; source: string | null; source_url: string | null; by: string | null };

export default async function Weather({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  const m = /^\d{4}-\d{2}$/.test(sv(sp, "m")) ? sv(sp, "m") : today().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const prev = iso(new Date(y, mo - 2, 1)).slice(0, 7), next = iso(new Date(y, mo, 1)).slice(0, 7);
  const from = `${m}-01`, to = iso(new Date(y, mo, 1));
  const rows = await q<Row>(
    `SELECT w.id, w.log_date, w.conditions, w.temp_high, w.temp_low, w.wind_kph, w.rain_mm, w.work_impact, w.hours_lost, w.notes, w.source, w.source_url, u.name AS by
     FROM weather_log w LEFT JOIN users u ON u.id = w.recorded_by WHERE w.project_id = $1 AND w.log_date >= $2 AND w.log_date < $3 ORDER BY w.log_date DESC`, [p.id, from, to]);
  const tot = (await q<{ days: number; rain_days: number; rain: number; stopped: number; delayed: number; hours: number }>(
    `SELECT count(*)::int AS days, count(*) FILTER (WHERE rain_mm > 0.2)::int AS rain_days, COALESCE(SUM(rain_mm),0) AS rain,
       count(*) FILTER (WHERE work_impact = 'stopped')::int AS stopped, count(*) FILTER (WHERE work_impact = 'delayed')::int AS delayed, COALESCE(SUM(hours_lost),0) AS hours
     FROM weather_log WHERE project_id = $1`, [p.id]))[0];
  const month = rows.reduce((a, r) => ({ rain: a.rain + (r.rain_mm ?? 0), rainDays: a.rainDays + ((r.rain_mm ?? 0) > 0.2 ? 1 : 0), hours: a.hours + r.hours_lost, stopped: a.stopped + (r.work_impact === "stopped" ? 1 : 0), delayed: a.delayed + (r.work_impact === "delayed" ? 1 : 0) }), { rain: 0, rainDays: 0, hours: 0, stopped: 0, delayed: 0 });
  const base = `/projects/${p.id}/weather`;
  const dateSel = /^\d{4}-\d{2}-\d{2}$/.test(sv(sp, "date")) ? sv(sp, "date") : today();
  const cur = (await q<Row>("SELECT w.*, NULL::text AS by FROM weather_log w WHERE w.project_id = $1 AND w.log_date = $2", [p.id, dateSel]))[0];
  // the website used last time is the default for the next entry
  const lastSource = (await q<{ source: string }>("SELECT source FROM weather_log WHERE project_id = $1 AND source IS NOT NULL ORDER BY log_date DESC, id DESC LIMIT 1", [p.id]))[0]?.source ?? WEATHER_SOURCES[0].name;
  const rowOf = new Map(rows.map((r) => [r.log_date, r]));
  const days = new Date(y, mo, 0).getDate();
  const monthLabel = new Date(y, mo - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
  const fmt = (v: number | null, unit: string) => (v == null ? "" : `${n1(v)}${unit}`);

  return (
    <>
      <div className="page-head"><h1>Weather</h1><span className="muted">One line per day, kept as evidence for delays and extensions of time</span></div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="row">
            <b>Check the weather on:</b>
            {WEATHER_SOURCES.map((w) => <a key={w.name} className="btn ghost sm" href={w.url} target="_blank" rel="noreferrer">{w.name} ↗</a>)}
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>Note the website you used with each day below, so the record can back up a delay or an extension-of-time claim.</div>
        </div>
        <div className="kpis">
          <div className="kpi" style={{ "--c": "#2f80ed" } as React.CSSProperties}><span className="muted small">Rain days · {monthLabel}</span><b>{month.rainDays}</b><span className="muted small">{n1(month.rain)} mm in total</span></div>
          <div className="kpi" style={{ "--c": "#f5a524" } as React.CSSProperties}><span className="muted small">Days delayed</span><b>{month.delayed}</b></div>
          <div className="kpi" style={{ "--c": "#e5484d" } as React.CSSProperties}><span className="muted small">Days stopped</span><b>{month.stopped}</b></div>
          <div className="kpi" style={{ "--c": "#8e4ec6" } as React.CSSProperties}><span className="muted small">Hours lost</span><b>{n1(month.hours)}</b></div>
          <div className="kpi" style={{ "--c": "#7a8796" } as React.CSSProperties}><span className="muted small">Whole project</span><b>{tot.stopped + tot.delayed}</b><span className="muted small">{tot.stopped} stopped · {tot.delayed} delayed · {n1(tot.hours)} h · {n1(tot.rain)} mm</span></div>
        </div>

        {canEdit && (
          <form key={dateSel} action={saveWeather} className="card" id="entry" style={{ marginBottom: 16 }}>
            <Hidden values={{ project_id: p.id }} />
            <h2>{cur ? `Update ${dmy(dateSel)}` : dateSel === today() ? "Log today" : `Log ${dmy(dateSel)}`}</h2>
            <div className="fields">
              <label className="f"><span>Date</span><DateField base={base} value={dateSel} /></label>
              <label className="f"><span>Conditions</span>
                <select name="conditions" defaultValue={cur?.conditions ?? "sunny"}>{WEATHER.map((w) => <option key={w.key} value={w.key}>{w.icon} {w.label}</option>)}</select></label>
              <label className="f"><span>High (°C)</span><input name="temp_high" inputMode="decimal" defaultValue={cur?.temp_high ?? ""} /></label>
              <label className="f"><span>Low (°C)</span><input name="temp_low" inputMode="decimal" defaultValue={cur?.temp_low ?? ""} /></label>
              <label className="f"><span>Wind (km/h)</span><input name="wind_kph" inputMode="decimal" defaultValue={cur?.wind_kph ?? ""} /></label>
              <label className="f"><span>Rain (mm)</span><input name="rain_mm" inputMode="decimal" defaultValue={cur?.rain_mm ?? ""} /></label>
              <label className="f"><span>Effect on work</span>
                <select name="work_impact" defaultValue={cur?.work_impact ?? "none"}>{IMPACTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
              <label className="f"><span>Hours lost</span><input name="hours_lost" inputMode="decimal" defaultValue={cur?.hours_lost || ""} /></label>
              <label className="f wide"><span>Source (website used)</span>
                <input name="source" list="wx-sources" defaultValue={cur ? (cur.source ?? "") : lastSource} placeholder="MSN Weather, or paste a web address" />
                <datalist id="wx-sources">{WEATHER_SOURCES.map((w) => <option key={w.name} value={w.name} />)}</datalist></label>
              <label className="f wide"><span>Link to the page used (optional)</span>
                <input name="source_url" type="url" defaultValue={cur?.source_url ?? ""} placeholder="https://www.meteoblue.com/pt/tempo/..." /></label>
              <label className="f wide"><span>Notes</span><input name="notes" defaultValue={cur?.notes ?? ""} placeholder="Concrete pour postponed, site closed from 14:00" /></label>
            </div>
            <div className="row" style={{ marginTop: 12 }}><button>{cur ? "Update day" : "Save day"}</button>{cur && <Link className="btn ghost" href={base}>New entry</Link>}
              <span className="muted small">Saving a date that already has an entry replaces it.</span></div>
          </form>
        )}

        <div className="row" style={{ marginBottom: 10 }}>
          <Link className="btn ghost sm" href={`${base}?m=${prev}`}>‹</Link>
          <b style={{ minWidth: 150, textAlign: "center" }}>{monthLabel}</b>
          <Link className="btn ghost sm" href={`${base}?m=${next}`}>›</Link>
          <Link className="btn ghost sm" href={base}>This month</Link>
        </div>
        <div className="row" style={{ gap: 3, marginBottom: 12, alignItems: "stretch" }} title="One cell per day">
          {Array.from({ length: days }, (_, i) => {
            const d = `${m}-${String(i + 1).padStart(2, "0")}`, r = rowOf.get(d);
            const w = r ? optOf(WEATHER, r.conditions) : null;
            const bad = r && r.work_impact !== "none";
            return (
              <Link key={d} href={`${base}?m=${m}&date=${d}#entry`} className="small" title={r ? `${dmy(d)} · ${w!.label}${bad ? ` · ${optOf(IMPACTS, r.work_impact).label}` : ""}` : `${dmy(d)} · not logged`}
                style={{ width: 30, textAlign: "center", padding: "3px 0", borderRadius: 4, textDecoration: "none", border: `1px solid ${bad ? "#e5484d" : "var(--line)"}`, background: r ? "#fff" : "#f1f4f7", color: r ? "inherit" : "#9aa7b6" }}>
                <div style={{ fontSize: 10 }}>{i + 1}</div><div className="wx" style={{ fontSize: 15 }}>{r ? (WEATHER.find((x) => x.key === r.conditions)?.icon ?? "") : "·"}</div>
              </Link>
            );
          })}
        </div>
        {rows.length === 0 ? <div className="empty">Nothing logged in {monthLabel}.</div> : (
          <table className="t">
            <thead><tr><th>Date</th><th>Conditions</th><th className="n">High</th><th className="n">Low</th><th className="n">Wind</th><th className="n">Rain</th><th>Effect on work</th><th className="n">Hours lost</th><th>Source</th><th>Notes</th><th>By</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const w = WEATHER.find((x) => x.key === r.conditions);
                return (
                  <tr key={r.id}>
                    <td>{dmy(r.log_date)}</td>
                    <td><span className="wx" title={w?.label}>{w?.icon}</span> {w?.label ?? r.conditions}</td>
                    <td className="n">{fmt(r.temp_high, "°")}</td><td className="n">{fmt(r.temp_low, "°")}</td><td className="n">{fmt(r.wind_kph, " km/h")}</td><td className="n">{fmt(r.rain_mm, " mm")}</td>
                    <td>{r.work_impact !== "none" ? <OptBadge list={IMPACTS} k={r.work_impact} /> : <span className="muted">—</span>}</td>
                    <td className="n">{r.hours_lost > 0 ? n1(r.hours_lost) : ""}</td>
                    <td className="small">{r.source ? ((r.source_url ?? sourceUrl(r.source)) ? <a href={(r.source_url ?? sourceUrl(r.source))!} target="_blank" rel="noreferrer">{r.source.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 28)} ↗</a> : r.source) : <span className="muted">—</span>}</td>
                    <td className="small">{r.notes}</td><td className="small">{r.by}</td>
                    <td className="n" style={{ whiteSpace: "nowrap" }}>
                      {canEdit && (
                        <span className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                          <Link className="btn ghost sm" href={`${base}?m=${m}&date=${r.log_date}#entry`}>Edit</Link>
                          <form action={deleteWeather}><Hidden values={{ project_id: p.id, id: r.id }} /><ConfirmButton className="link muted small" message="Delete this day from the ledger?">delete</ConfirmButton></form>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
