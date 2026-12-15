"use client";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { deletePdfPages } from "@/app/actions/plans";
import { useT } from "@/lib/i18n/client";

/**
 * A PDF sheet in the plan viewer, with what the browser's own PDF window lacks in the app (and doesn't show at all in
 * phone browsers): zoom (buttons, mouse wheel, two-finger pinch), drag to move around, fit to width / page, page by page,
 * and a Pages panel where an editor ticks pages nobody needs and deletes them from the file.
 * The reader is pdf.js; its worker file is served from /pdfjs.
 */

const MIN = 0.03, MAX = 12;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));
const MB = (n: number) => `${(n / 1048576).toFixed(n < 10485760 ? 2 : 1)} MB`;

export function PdfView({ url, projectId, sheetId, versionNo, canEdit }: { url: string; projectId: number; sheetId: number; versionNo: number; canEdit: boolean }) {
  const { t } = useT();
  const router = useRouter();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [fit, setFit] = useState<"width" | "page" | null>("width");
  const [scale, setScale] = useState(0.5);
  const [shown, setShown] = useState(0.5); // the scale the bitmap was last drawn at (drawing waits for zooming to settle)
  const [base, setBase] = useState<{ w: number; h: number } | null>(null); // the page at scale 1 (1 PDF point = 1 CSS px)
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [panel, setPanel] = useState(true); // open by default (on a wide enough screen), unless it was closed last time
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const anchor = useRef<{ left: number; top: number } | null>(null);
  // room around the page, so it can be dragged freely (also when it fits the window)
  const padX = Math.max(24, Math.round(box.w * 0.45)), padY = Math.max(24, Math.round(box.h * 0.45));

  useEffect(() => {
    try {
      const saved = localStorage.getItem("siteagent.pdfpanel");
      setPanel(saved ? saved === "1" : window.innerWidth >= 900);
    } catch {}
  }, []);
  const togglePanel = () => setPanel((v) => { try { localStorage.setItem("siteagent.pdfpanel", v ? "0" : "1"); } catch {} return !v; });

  useEffect(() => { try { const m = sessionStorage.getItem("siteagent.pdfmsg"); if (m) { setMsg(m); sessionStorage.removeItem("siteagent.pdfmsg"); } } catch {} }, []);

  // load the file
  useEffect(() => {
    let dead = false;
    let task: { promise: Promise<PDFDocumentProxy>; destroy(): Promise<void> } | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
        let d: PDFDocumentProxy;
        try {
          task = pdfjs.getDocument({ url, withCredentials: true });
          d = await task.promise;
        } catch (first) {
          // A browser whose cache can't take a big file fails the streamed read: fetch it whole, bypassing the cache.
          if (dead) return;
          const r = await fetch(url, { cache: "no-store", credentials: "same-origin" }).catch(() => null);
          if (!r || !r.ok) throw first;
          task = pdfjs.getDocument({ data: new Uint8Array(await r.arrayBuffer()) });
          d = await task.promise;
        }
        if (dead) { void d.destroy(); return; }
        setDoc(d);
      } catch (e) {
        if (!dead) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { dead = true; void task?.destroy(); };
  }, [url]);

  // size of the window the page sits in
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // size of the current page
  useEffect(() => {
    if (!doc) return;
    let dead = false;
    void doc.getPage(page).then((pg) => { if (!dead) { const v = pg.getViewport({ scale: 1 }); setBase({ w: v.width, h: v.height }); } });
    return () => { dead = true; };
  }, [doc, page]);

  // fit to width / page follows the window and the page
  useEffect(() => {
    if (!fit || !base || !box.w) return;
    const w = (box.w - 24) / base.w, h = (box.h - 24) / base.h;
    setScale(clamp(fit === "width" ? w : Math.min(w, h)));
  }, [fit, base, box]);

  // the bitmap is drawn once zooming has settled (the page is stretched in the meantime)
  useEffect(() => { const id = setTimeout(() => setShown(scale), 160); return () => clearTimeout(id); }, [scale]);

  useEffect(() => {
    if (!doc || !base || !canvas.current) return;
    let dead = false;
    let task: { promise: Promise<void>; cancel(): void } | null = null;
    setDrawing(true);
    (async () => {
      try {
        const pg = await doc.getPage(page);
        const dpr = window.devicePixelRatio || 1;
        let s = shown * dpr;
        const k = Math.min(1, 8192 / (Math.max(base.w, base.h) * s), Math.sqrt(36e6 / (base.w * base.h * s * s)));
        s *= k;
        const vp = pg.getViewport({ scale: s });
        const off = document.createElement("canvas"); // drawn off screen first, so the page never blinks blank
        off.width = Math.max(1, Math.floor(vp.width));
        off.height = Math.max(1, Math.floor(vp.height));
        task = pg.render({ canvas: off, viewport: vp });
        await task.promise;
        if (dead || !canvas.current) return;
        const c = canvas.current;
        c.width = off.width; c.height = off.height;
        c.getContext("2d")!.drawImage(off, 0, 0);
        setDrawing(false);
      } catch (e) {
        if (!dead && (e as { name?: string }).name !== "RenderingCancelledException") { setErr(e instanceof Error ? e.message : String(e)); setDrawing(false); }
      }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, page, base, shown]);

  function zoomTo(next: number, ax?: number, ay?: number) {
    const el = scroller.current;
    const n = clamp(next);
    if (el && n !== scale) {
      const x = ax ?? el.clientWidth / 2, y = ay ?? el.clientHeight / 2, r = n / scale;
      anchor.current = { left: (el.scrollLeft + x - padX) * r + padX - x, top: (el.scrollTop + y - padY) * r + padY - y };
    }
    setFit(null);
    setScale(n);
  }
  // a new page, or a fit to the window, starts with the page's corner just inside the window
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && fit && base && box.w) { el.scrollLeft = padX - 12; el.scrollTop = padY - 12; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, base, box.w, box.h, page]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && anchor.current) { el.scrollLeft = anchor.current.left; el.scrollTop = anchor.current.top; anchor.current = null; }
  }, [scale]);

  // the mouse wheel zooms at the pointer
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); // the wheel zooms (like in the image plans); move around by dragging
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; // some mice report lines, not pixels
      zoomRef.current(scaleRef.current * Math.exp(-dy * (e.ctrlKey ? 0.0025 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // mouse: drag to move; touch: one finger scrolls (the browser), two fingers pinch
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const dist = () => { const [a, b] = [...touches.current.values()]; return Math.hypot(a!.x - b!.x, a!.y - b!.y); };
  function down(e: React.PointerEvent<HTMLDivElement>) {
    const el = scroller.current!;
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) pinch.current = { d: dist(), s: scale };
      return;
    }
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    el.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const el = scroller.current!;
    if (e.pointerType === "touch") {
      if (!touches.current.has(e.pointerId)) return;
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2 && pinch.current) {
        const [a, b] = [...touches.current.values()];
        const r = el.getBoundingClientRect();
        zoomTo(pinch.current.s * (dist() / pinch.current.d), (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top);
      }
      return;
    }
    if (!drag.current) return;
    el.scrollLeft = drag.current.l - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.t - (e.clientY - drag.current.y);
  }
  function up(e: React.PointerEvent<HTMLDivElement>) {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    drag.current = null;
  }

  const n = doc?.numPages ?? 0;
  const go = (p: number) => { if (n) setPage(Math.min(n, Math.max(1, Math.round(p) || 1))); };
  const cssW = base ? base.w * scale : 0, cssH = base ? base.h * scale : 0;

  function remove() {
    if (!picked.size || !confirm(t("Delete {n} pages from this PDF? They are removed from the file for good.", { n: picked.size }))) return;
    start(async () => {
      const r = await deletePdfPages(projectId, sheetId, versionNo, [...picked]);
      if ("error" in r) { setMsg(r.error); return; }
      try { sessionStorage.setItem("siteagent.pdfmsg", t("{n} pages left. The file went from {a} to {b}.", { n: r.left, a: MB(r.before), b: MB(r.after) })); } catch {}
      setPicked(new Set());
      router.refresh();
    });
  }

  return (
    <div className="viewer pdfv">
      <div className="vtool noprint">
        {n > 1 && (
          <>
            <button className="tbtn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t("Previous page")}>‹</button>
            <input className="pgno" value={page} inputMode="numeric" onChange={(e) => go(Number(e.target.value))} aria-label={t("Page")} />
            <span className="small muted">/ {n}</span>
            <button className="tbtn" onClick={() => go(page + 1)} disabled={page >= n} aria-label={t("Next page")}>›</button>
            <span className="vsep" />
          </>
        )}
        <button className="tbtn" onClick={() => zoomTo(scale / 1.25)} aria-label={t("Zoom out")}>−</button>
        <span className="small" style={{ minWidth: 42, textAlign: "center" }}>{Math.round(scale * 100)}%</span>
        <button className="tbtn" onClick={() => zoomTo(scale * 1.25)} aria-label={t("Zoom in")}>+</button>
        <button className={`tbtn${fit === "width" ? " on" : ""}`} onClick={() => setFit("width")}>{t("Fit width")}</button>
        <button className={`tbtn${fit === "page" ? " on" : ""}`} onClick={() => setFit("page")}>{t("Fit page")}</button>
        <button className="tbtn" onClick={() => zoomTo(1)}>100%</button>
        {n > 1 && (<><span className="vsep" /><button className={`tbtn${panel ? " on" : ""}`} onClick={togglePanel}>▦ {t("Pages")}</button></>)}
        <span className="vsep" />
        <a className="tbtn" href={`${url}?download=1`} style={{ textDecoration: "none" }}>⬇ {t("Download")}</a>
        <span className="small muted hint-drag">✋ {t("Drag to move · wheel to zoom")}</span>
        {drawing && <span className="spin" aria-label={t("Working…")} />}
        {msg && <span className="small" style={{ fontWeight: 600, marginLeft: 6 }}>{msg}</span>}
      </div>
      <div className="pdfv-body">
        <div ref={scroller} className="pdfv-scroll" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {err ? <div className="empty" style={{ margin: 40 }}>{t("This PDF could not be shown: {why}", { why: err })}</div> : (
            <div style={{ position: "relative", width: cssW + 2 * padX, height: cssH + 2 * padY }}>
              {!doc && <span className="spin" style={{ position: "absolute", left: padX, top: padY }} />}
              <canvas ref={canvas} style={{ position: "absolute", left: padX, top: padY, width: cssW, height: cssH, background: "#fff", boxShadow: "0 1px 8px rgba(0,0,0,.25)", display: base && doc ? "block" : "none" }} />
            </div>
          )}
        </div>
        {panel && doc && (
          <div className="pdfv-thumbs noprint">
            <div className="pdfv-thead">
              <b>{t("Pages")}</b>
              {canEdit && (
                <>
                  <button className="ghost sm" onClick={() => setPicked(picked.size ? new Set() : new Set(Array.from({ length: n }, (_, i) => i + 1)))}>{picked.size ? t("Clear") : t("Select all")}</button>
                  <button className="danger sm" disabled={!picked.size || picked.size >= n || busy} onClick={remove}>{busy ? t("Working…") : t("Delete {n}", { n: picked.size })}</button>
                </>
              )}
            </div>
            {canEdit && <div className="muted small" style={{ padding: "0 10px 8px" }}>{t("Tick the pages nobody needs, then delete them. The file gets smaller.")}</div>}
            {Array.from({ length: n }, (_, i) => i + 1).map((p) => (
              <Thumb key={p} doc={doc} n={p} here={p === page} picked={picked.has(p)} canEdit={canEdit}
                onGo={() => setPage(p)} onTick={() => setPicked((s) => { const c = new Set(s); if (c.has(p)) c.delete(p); else c.add(p); return c; })} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** One page of the Pages panel: a small picture (drawn when it scrolls into view), its number and a tick box. */
function Thumb({ doc, n, here, picked, canEdit, onGo, onTick }: { doc: PDFDocumentProxy; n: number; here: boolean; picked: boolean; canEdit: boolean; onGo(): void; onTick(): void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let dead = false;
    let task: { promise: Promise<void>; cancel(): void } | null = null;
    (async () => {
      try {
        const pg = await doc.getPage(n);
        const v0 = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: (140 * (window.devicePixelRatio || 1)) / v0.width });
        const c = cv.current;
        if (!c || dead) return;
        c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        task = pg.render({ canvas: c, viewport: vp });
        await task.promise;
      } catch { /* cancelled or unreadable: the box stays empty */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [seen, doc, n]);
  return (
    <div ref={wrap} className={`pthumb${here ? " here" : ""}${picked ? " picked" : ""}`}>
      <button type="button" className="pthumb-pic" onClick={onGo} aria-label={`${n}`}><canvas ref={cv} /></button>
      <div className="pthumb-foot">
        {canEdit ? <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={picked} onChange={onTick} /> {n}</label> : <span className="small">{n}</span>}
      </div>
    </div>
  );
}
