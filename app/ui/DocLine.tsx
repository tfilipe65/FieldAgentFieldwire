"use client";
import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";

/** One document in a list: its name opens the PDF or picture in place, right under the line, so nothing has to open outside the app. */
export function DocLine({ id, name, mime, title, chip, meta, children }: { id: number; name: string; mime: string; title: string; chip?: string; meta: string; children?: ReactNode }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const pdf = mime === "application/pdf", img = mime.startsWith("image/"), viewable = pdf || img;
  return (
    <div className={`rrow${open ? " open" : ""}`}>
      <span className={`ftype ${pdf ? "pdf" : ""}`}>{pdf ? "PDF" : img ? "IMG" : "DOC"}</span>
      {viewable
        ? <button type="button" className="rtitle" title={title} onClick={() => setOpen(!open)}><b>{name}</b> <span className="muted small">{open ? t("hide") : t("view")}</span></button>
        : <a className="rtitle" href={`/files/${id}?download=1`} title={title}><b>{name}</b></a>}
      {chip && <span className="chip">{chip}</span>}
      <span className="muted small rdate">{meta}</span>
      <a className="btn ghost sm" href={`/files/${id}?download=1`}>{t("Download")}</a>
      {children}
      {open && (pdf ? <iframe className="rview" src={`/files/${id}`} title={name} /> : <img className="rview" src={`/files/${id}`} alt={name} />)}
    </div>
  );
}
