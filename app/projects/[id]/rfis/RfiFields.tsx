import { IMPACT } from "@/lib/controls";
import type { Loc } from "@/lib/queries";
import type { TradeOpt } from "@/lib/records";

export type RfiValues = {
  subject?: string; question?: string | null; ball_in_court?: number | null; trade_id?: number | null; spec_section?: string | null; drawing_ref?: string | null;
  location_id?: number | null; due_date?: string | null; cost_impact?: string; cost_amount?: number | null; schedule_impact?: string; schedule_days?: number | null;
};

export function RfiFields({ v = {}, people, trades, locs }: { v?: RfiValues; people: { id: number; name: string }[]; trades: TradeOpt[]; locs: Loc[] }) {
  return (
    <div className="fields">
      <label className="f wide"><span>Subject</span><input name="subject" required defaultValue={v.subject} placeholder="Beam B4 depth at the stair opening" autoFocus={!v.subject} /></label>
      <label className="f wide"><span>Question</span><textarea name="question" rows={4} defaultValue={v.question ?? ""} placeholder="What do you need answered? Include the drawing, detail or spec reference." /></label>
      <label className="f"><span>Ball in court (who must answer)</span>
        <select name="ball_in_court" defaultValue={v.ball_in_court ?? ""}><option value="">Nobody yet</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="f"><span>Answer needed by</span><input type="date" name="due_date" defaultValue={v.due_date ?? ""} /></label>
      <label className="f"><span>Trade</span>
        <select name="trade_id" defaultValue={v.trade_id ?? ""}><option value="">None</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <label className="f"><span>Location</span>
        <select name="location_id" defaultValue={v.location_id ?? ""}><option value="">None</option>{locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select></label>
      <label className="f"><span>Spec section</span><input name="spec_section" defaultValue={v.spec_section ?? ""} placeholder="03 30 00" /></label>
      <label className="f"><span>Drawing / detail</span><input name="drawing_ref" defaultValue={v.drawing_ref ?? ""} placeholder="A-102, detail 4" /></label>
      <label className="f"><span>Cost impact</span>
        <select name="cost_impact" defaultValue={v.cost_impact ?? "tbd"}>{IMPACT.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
      <label className="f"><span>Cost estimate (€)</span><input name="cost_amount" inputMode="decimal" defaultValue={v.cost_amount ?? ""} /></label>
      <label className="f"><span>Schedule impact</span>
        <select name="schedule_impact" defaultValue={v.schedule_impact ?? "tbd"}>{IMPACT.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
      <label className="f"><span>Delay (days)</span><input name="schedule_days" inputMode="numeric" defaultValue={v.schedule_days ?? ""} /></label>
    </div>
  );
}
