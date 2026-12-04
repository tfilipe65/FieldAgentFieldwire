import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPage } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { assignable } from "@/lib/queries";
import { recordFiles, recordNotes, tradesOf } from "@/lib/records";
import { dmy, today } from "@/lib/fmt";
import { SUBMITTAL_DONE, SUBMITTAL_KINDS, SUBMITTAL_STATUSES, optOf } from "@/lib/controls";
import { deleteSubmittal, newRevision, respondSubmittal, saveSubmittal } from "@/app/actions/submittals";
import { Attachments, Thread } from "@/app/ui/Record";
import { ConfirmButton } from "@/app/ui/Confirm";
import { Avatar, Badge, OptBadge, Flash, Hidden, type SP } from "@/app/ui/bits";
import { SubmittalFields } from "../SubmittalFields";
import { getT } from "@/lib/i18n/server";

type Sub = {
  id: number; number: number; title: string; spec_section: string | null; kind: string; status: string; revision: number; trade_id: number | null; ball_in_court: number | null;
  submit_by: string | null; due_date: string | null; required_on_site: string | null; lead_time_days: number | null; description: string | null; ball: string | null; creator: string | null; created_at: string;
};

export default async function SubmittalPage({ params, searchParams }: { params: Promise<{ id: string; subId: string }>; searchParams: Promise<SP> }) {
  const { id, subId } = await params;
  const sp = await searchParams;
  const { u, p, canEdit, isAdmin } = await projectPage(id);
  const { t } = await getT();
  const sid = Number(subId);
  const s = Number.isInteger(sid) ? await q1<Sub>(
    `SELECT s.*, b.name AS ball, c.name AS creator FROM submittals s LEFT JOIN users b ON b.id = s.ball_in_court LEFT JOIN users c ON c.id = s.created_by
     WHERE s.id = $1 AND s.project_id = $2`, [sid, p.id]) : null;
  if (!s) notFound();
  const [notes, files, trades, people] = await Promise.all([recordNotes("submittal", s.id), recordFiles("submittal", s.id), tradesOf(p.id), assignable(p.id)]);
  const base = `/projects/${p.id}/submittals`, here = `${base}/${s.id}`;
  const live = !SUBMITTAL_DONE.includes(s.status);
  const late = live && !!s.due_date && s.due_date < today();
  const kind = t(SUBMITTAL_KINDS.find(([k]) => k === s.kind)?.[1] ?? s.kind);
  const trade = trades.find((x) => x.id === s.trade_id)?.label;
  // when it should have been ordered to reach site on time
  const orderBy = s.required_on_site && s.lead_time_days != null ? (() => { const d = new Date(s.required_on_site + "T00:00:00"); d.setDate(d.getDate() - s.lead_time_days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })() : null;

  return (
    <>
      <div className="page-head">
        <Link href={base} className="muted">‹ {t("Submittals")}</Link>
        <h1><span className="muted">SUB {s.number}{s.revision > 0 && `.${s.revision}`}</span> {s.title}</h1>
        <OptBadge list={SUBMITTAL_STATUSES} k={s.status} />
        {late && <span className="overdue">{t("Review overdue")}</span>}
        {canEdit && (s.status === "revise" || s.status === "rejected") && (
          <form action={newRevision} style={{ marginLeft: "auto" }}><Hidden values={{ project_id: p.id, id: s.id }} /><button>{t("Submit revision {n}", { n: s.revision + 1 })}</button></form>
        )}
      </div>
      <div className="main">
        <Flash sp={sp} ok="Saved." />
        <div className="split">
          <div className="stack">
            {canEdit && (
              <div className="card">
                <h2>{t("Review")}</h2>
                <form action={respondSubmittal} className="stack">
                  <Hidden values={{ project_id: p.id, id: s.id }} />
                  <div className="fields">
                    <label className="f"><span>{t("Status")}</span>
                      <select name="status" defaultValue={s.status}>{SUBMITTAL_STATUSES.map((o) => <option key={o.key} value={o.key}>{t(o.label)}</option>)}</select></label>
                    <label className="f"><span>{t("Ball in court")}</span>
                      <select name="ball_in_court" defaultValue={s.ball_in_court ?? ""}><option value="">{t("Nobody")}</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  </div>
                  <textarea name="body" rows={2} placeholder={t("Reviewer comments (optional)")} />
                  <div><button>{t("Update status")}</button></div>
                </form>
              </div>
            )}
            <div className="card">
              <h2>{t("Details")}</h2>
              {canEdit ? (
                <form action={saveSubmittal}>
                  <Hidden values={{ project_id: p.id, id: s.id }} />
                  <SubmittalFields v={s} people={people} trades={trades} />
                  <div className="row" style={{ marginTop: 12 }}><button>{t("Save changes")}</button></div>
                </form>
              ) : (
                <dl className="kv">
                  <dt>{t("Spec section")}</dt><dd>{s.spec_section ?? "—"}</dd><dt>{t("Type")}</dt><dd>{kind}</dd><dt>{t("Trade")}</dt><dd>{trade ?? "—"}</dd><dt>{t("Ball in court")}</dt><dd>{s.ball ?? "—"}</dd>
                  <dt>{t("Submit by")}</dt><dd>{dmy(s.submit_by) || "—"}</dd><dt>{t("Review due")}</dt><dd>{dmy(s.due_date) || "—"}</dd><dt>{t("Required on site")}</dt><dd>{dmy(s.required_on_site) || "—"}</dd>
                  <dt>{t("Lead time")}</dt><dd>{s.lead_time_days != null ? t("{n} days", { n: s.lead_time_days }) : "—"}</dd><dt>{t("Description")}</dt><dd style={{ whiteSpace: "pre-wrap" }}>{s.description ?? "—"}</dd>
                </dl>
              )}
            </div>
            <div className="card"><h2>{t("History and comments")}</h2>
              <Thread projectId={p.id} type="submittal" recordId={s.id} notes={notes} back={here} uid={u.uid} isAdmin={isAdmin} /></div>
          </div>
          <div className="stack">
            <div className="card">
              <h2>{t("At a glance")}</h2>
              <dl className="kv">
                <dt>{t("Type")}</dt><dd>{kind}</dd>
                <dt>{t("Revision")}</dt><dd>{s.revision}</dd>
                <dt>{t("Ball in court")}</dt><dd>{s.ball && live ? <span className="ball"><Avatar name={s.ball} />{s.ball}</span> : "—"}</dd>
                <dt>{t("Required on site")}</dt><dd>{dmy(s.required_on_site) || "—"}</dd>
                {orderBy && <><dt>{t("Order / approve by")}</dt><dd className={live && orderBy < today() ? "overdue" : ""}>{dmy(orderBy)}</dd></>}
                <dt>{t("Created by")}</dt><dd>{s.creator ?? "—"}</dd>
              </dl>
            </div>
            <div className="card"><h2>{t("Attachments")}</h2><Attachments projectId={p.id} type="submittal" recordId={s.id} files={files} back={here} canEdit={canEdit} /></div>
            {canEdit && (
              <form action={deleteSubmittal}><Hidden values={{ project_id: p.id, id: s.id }} />
                <ConfirmButton className="link muted small" message={t("Delete this submittal and its attachments for good?")}>{t("Delete this submittal")}</ConfirmButton></form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
