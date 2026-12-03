import { CHANGE_REASONS, SCOPES } from "@/lib/controls";
import type { TradeOpt } from "@/lib/records";

export type ChangeValues = {
  title?: string; description?: string | null; reason?: string; scope?: string; trade_id?: number | null; rfi_id?: number | null;
  rom?: number | null; schedule_days?: number | null; due_date?: string | null;
};

export function ChangeFields({ v = {}, trades, rfis, hideRom }: { v?: ChangeValues; trades: TradeOpt[]; rfis: { id: number; number: number; subject: string }[]; hideRom?: boolean }) {
  return (
    <div className="fields">
      <label className="f wide"><span>Title</span><input name="title" required defaultValue={v.title} placeholder="Upgrade kitchen island to quartz" autoFocus={!v.title} /></label>
      <label className="f wide"><span>Description</span><textarea name="description" rows={3} defaultValue={v.description ?? ""} /></label>
      <label className="f"><span>Reason</span>
        <select name="reason" defaultValue={v.reason ?? "other"}>{CHANGE_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="f"><span>Scope</span>
        <select name="scope" defaultValue={v.scope ?? "tbd"}>{SCOPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="f"><span>Trade</span>
        <select name="trade_id" defaultValue={v.trade_id ?? ""}><option value="">None</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <label className="f"><span>From RFI</span>
        <select name="rfi_id" defaultValue={v.rfi_id ?? ""}><option value="">None</option>{rfis.map((r) => <option key={r.id} value={r.id}>RFI {r.number} {r.subject}</option>)}</select></label>
      {!hideRom && <label className="f"><span>Rough estimate (€)</span><input name="rom" inputMode="decimal" defaultValue={v.rom ?? ""} placeholder="Used until you add line items" /></label>}
      {hideRom && <input type="hidden" name="rom" value={v.rom ?? ""} />}
      <label className="f"><span>Schedule impact (days)</span><input name="schedule_days" inputMode="numeric" defaultValue={v.schedule_days ?? ""} /></label>
      <label className="f"><span>Decision needed by</span><input type="date" name="due_date" defaultValue={v.due_date ?? ""} /></label>
    </div>
  );
}
