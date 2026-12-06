import { CHANGE_REASONS, SCOPES } from "@/lib/controls";
import type { TradeOpt } from "@/lib/records";
import { getT } from "@/lib/i18n/server";
import { q } from "@/lib/db";

export type ChangeValues = {
  title?: string; description?: string | null; reason?: string; scope?: string; trade_id?: number | null; rfi_id?: number | null;
  rom?: number | null; schedule_days?: number | null; due_date?: string | null; budget_line_id?: number | null;
};

export async function ChangeFields({ v = {}, trades, rfis, hideRom, projectId }: { v?: ChangeValues; projectId?: number; trades: TradeOpt[]; rfis: { id: number; number: number; subject: string }[]; hideRom?: boolean }) {
  const { t } = await getT();
  // the budget line a change counts against
  const lines = projectId ? await q<{ id: number; code: string; description: string }>("SELECT id, code, description FROM budget_lines WHERE project_id = $1", [projectId]) : [];
  lines.sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true, sensitivity: "base" })); // number order, not text order
  return (
    <div className="fields">
      <label className="f wide"><span>{t("Title")}</span><input name="title" required defaultValue={v.title} placeholder={t("Upgrade kitchen island to quartz")} autoFocus={!v.title} /></label>
      <label className="f wide"><span>{t("Description")}</span><textarea name="description" rows={3} defaultValue={v.description ?? ""} /></label>
      <label className="f"><span>{t("Reason")}</span>
        <select name="reason" defaultValue={v.reason ?? "other"}>{CHANGE_REASONS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
      <label className="f"><span>{t("Scope")}</span>
        <select name="scope" defaultValue={v.scope ?? "tbd"}>{SCOPES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
      <label className="f"><span>{t("Trade")}</span>
        <select name="trade_id" defaultValue={v.trade_id ?? ""}><option value="">{t("None")}</option>{trades.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <label className="f"><span>{t("From RFI")}</span>
        <select name="rfi_id" defaultValue={v.rfi_id ?? ""}><option value="">{t("None")}</option>{rfis.map((r) => <option key={r.id} value={r.id}>RFI {r.number} {r.subject}</option>)}</select></label>
      {!hideRom && <label className="f"><span>{t("Rough estimate (€)")}</span><input name="rom" inputMode="decimal" defaultValue={v.rom ?? ""} placeholder={t("Used until you add line items")} /></label>}
      {hideRom && <input type="hidden" name="rom" value={v.rom ?? ""} />}
      {lines.length > 0 && <label className="f"><span>{t("Budget code")}</span>
        <select name="budget_line_id" defaultValue={v.budget_line_id ?? ""}><option value="">{t("None")}</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.code} {l.description}</option>)}</select></label>}
      <label className="f"><span>{t("Schedule impact (days)")}</span><input name="schedule_days" inputMode="numeric" defaultValue={v.schedule_days ?? ""} /></label>
      <label className="f"><span>{t("Decision needed by")}</span><input type="date" name="due_date" defaultValue={v.due_date ?? ""} /></label>
    </div>
  );
}
