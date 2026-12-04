import { SUBMITTAL_KINDS } from "@/lib/controls";
import type { TradeOpt } from "@/lib/records";
import { getT } from "@/lib/i18n/server";

export type SubValues = {
  title?: string; spec_section?: string | null; kind?: string; trade_id?: number | null; ball_in_court?: number | null; submit_by?: string | null;
  due_date?: string | null; required_on_site?: string | null; lead_time_days?: number | null; description?: string | null;
};

export async function SubmittalFields({ v = {}, people, trades }: { v?: SubValues; people: { id: number; name: string }[]; trades: TradeOpt[] }) {
  const { t } = await getT();
  return (
    <div className="fields">
      <label className="f wide"><span>{t("Title")}</span><input name="title" required defaultValue={v.title} placeholder={t("Porcelain tiles, ground floor")} autoFocus={!v.title} /></label>
      <label className="f"><span>{t("Spec section")}</span><input name="spec_section" defaultValue={v.spec_section ?? ""} placeholder="09 30 00" /></label>
      <label className="f"><span>{t("Type")}</span>
        <select name="kind" defaultValue={v.kind ?? "product_data"}>{SUBMITTAL_KINDS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
      <label className="f"><span>{t("Responsible trade")}</span>
        <select name="trade_id" defaultValue={v.trade_id ?? ""}><option value="">{t("None")}</option>{trades.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <label className="f"><span>{t("Ball in court (reviewer)")}</span>
        <select name="ball_in_court" defaultValue={v.ball_in_court ?? ""}><option value="">{t("Nobody yet")}</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="f"><span>{t("Submit by")}</span><input type="date" name="submit_by" defaultValue={v.submit_by ?? ""} /></label>
      <label className="f"><span>{t("Review due")}</span><input type="date" name="due_date" defaultValue={v.due_date ?? ""} /></label>
      <label className="f"><span>{t("Required on site")}</span><input type="date" name="required_on_site" defaultValue={v.required_on_site ?? ""} /></label>
      <label className="f"><span>{t("Lead time (days)")}</span><input name="lead_time_days" inputMode="numeric" defaultValue={v.lead_time_days ?? ""} /></label>
      <label className="f wide"><span>{t("Description")}</span><textarea name="description" rows={3} defaultValue={v.description ?? ""} /></label>
    </div>
  );
}
