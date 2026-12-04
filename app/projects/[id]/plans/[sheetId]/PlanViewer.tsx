"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { STATUSES, statusOf } from "@/lib/status";
import { createTask, movePin } from "@/app/actions/tasks";
import { addMarkup, clearMarkups, deleteMarkup, setScale } from "@/app/actions/plans";
import { useT } from "@/lib/i18n/client";

export type Pin = { id: number; number: number; title: string; status: string; x: number; y: number; assignee: string | null };
export type Mark = { id: number; kind: string; color: string; data: { x1?: number; y1?: number; x2?: number; y2?: number; x?: number; y?: number; text?: string; pts?: [number, number][] } };
type Option = { id: number; name: string };
type Tool = "pan" | "pin" | "rect" | "ellipse" | "line" | "arrow" | "text" | "pen" | "measure" | "calibrate";
type Pt = { x: number; y: number };

const COLORS = ["#e5484d", "#f5a524", "#2ba24c", "#1f7ae0", "#8e4ec6", "#1c2733"];

export function PlanViewer(props: {
  projectId: number; sheetId: number; sheetUrl: string; imageUrl: string | null; ghostUrl: string | null; scalePpu: number | null;
  pins: Pin[]; markups: Mark[]; canEdit: boolean; cats: Option[]; people: Option[]; locs: (Option & { depth: number })[];
  focusTask: number | null; isPdf: boolean;
}) {
  const { projectId, sheetId, imageUrl, ghostUrl, pins, markups, canEdit, scalePpu } = props;
  const router = useRouter();
  const { t, tag } = useT();
  const box = useRef<HTMLDivElement>(null);
  const imgEl = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [tool, setTool] = useState<Tool>("pan");
  const [color, setColor] = useState(COLORS[0]);
  const [draft, setDraft] = useState<{ kind: string; a: Pt; b: Pt; pts: [number, number][] } | null>(null);
  const [pending, setPending] = useState<Mark[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [popup, setPopup] = useState<{ kind: "new"; at: Pt } | { kind: "task"; id: number } | null>(
    props.focusTask ? { kind: "task", id: props.focusTask } : null);
  const [measure, setMeasure] = useState<{ a: Pt; b: Pt | null } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ghostOpacity, setGhostOpacity] = useState(0.6);
  const [dragPin, setDragPin] = useState<{ id: number; x: number; y: number } | null>(null);
  const [, startT] = useTransition();
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<{ kind: "pan" | "pinch" | "draw" | "pin"; sx: number; sy: number; vx: number; vy: number; dist?: number; vs?: number; moved?: boolean; pinId?: number } | null>(null);

  useEffect(() => { setPending([]); }, [markups]);
  // the server-rendered <img> can finish loading before React attaches onLoad
  useEffect(() => {
    const i = imgEl.current;
    if (i && i.complete && i.naturalWidth) setSize({ w: i.naturalWidth, h: i.naturalHeight });
  }, [imageUrl]);

  function fit(sz = size) {
    const el = box.current;
    if (!el || !sz) return;
    const s = Math.min(el.clientWidth / sz.w, el.clientHeight / sz.h) * 0.96;
    setView({ s, x: (el.clientWidth - sz.w * s) / 2, y: (el.clientHeight - sz.h * s) / 2 });
  }
  useEffect(() => {
    if (!size) return;
    fit(size);
    const ro = new ResizeObserver(() => fit(size));
    ro.observe(box.current!);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  // focus a task pin: centre on it
  useEffect(() => {
    if (!size || !props.focusTask || !box.current) return;
    const p = pins.find((x) => x.id === props.focusTask);
    if (!p) return;
    const s = Math.max(view.s, 0.9);
    setView({ s, x: box.current.clientWidth / 2 - p.x * size.w * s, y: box.current.clientHeight / 2 - p.y * size.h * s });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, props.focusTask]);

  const toImg = (cx: number, cy: number): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.s / size!.w, y: (cy - r.top - view.y) / view.s / size!.h };
  };
  const toScreen = (p: Pt) => ({ x: p.x * size!.w * view.s + view.x, y: p.y * size!.h * view.s + view.y });
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

  function zoomAt(factor: number, cx: number, cy: number) {
    setView((v) => {
      const s = Math.min(8, Math.max(0.05, v.s * factor));
      return { s, x: cx - ((cx - v.x) / v.s) * s, y: cy - ((cy - v.y) / v.s) * s };
    });
  }
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const dist = (a: Pt, b: Pt) => Math.hypot((b.x - a.x) * size!.w, (b.y - a.y) * size!.h) / size!.w; // in sheet widths

  function onDown(e: React.PointerEvent) {
    if (!size) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const target = e.target as HTMLElement;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", sx: 0, sy: 0, vx: view.x, vy: view.y, vs: view.s, dist: Math.hypot(a.x - b.x, a.y - b.y) };
      setDraft(null);
      return;
    }
    const pinId = target.closest("[data-pin]")?.getAttribute("data-pin");
    if (pinId && tool === "pan") {
      gesture.current = { kind: "pin", sx: e.clientX, sy: e.clientY, vx: 0, vy: 0, pinId: Number(pinId) };
      return;
    }
    const mid = target.closest("[data-mid]")?.getAttribute("data-mid");
    if (mid && tool === "pan") { setSel(Number(mid)); setPopup(null); return; }
    const p = toImg(e.clientX, e.clientY);
    if (tool === "pan") {
      setSel(null);
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    } else if (["rect", "ellipse", "line", "arrow", "pen"].includes(tool)) {
      if (!canEdit) return;
      gesture.current = { kind: "draw", sx: 0, sy: 0, vx: 0, vy: 0 };
      setDraft({ kind: tool, a: p, b: p, pts: [[p.x, p.y]] });
    }
  }
  function onMove(e: React.PointerEvent) {
    if (!size) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = box.current!.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      const s = Math.min(8, Math.max(0.05, g.vs! * (d / g.dist!)));
      setView({ s, x: cx - ((cx - g.vx) / g.vs!) * s, y: cy - ((cy - g.vy) / g.vs!) * s });
    } else if (g.kind === "pan") {
      setView((v) => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }));
    } else if (g.kind === "pin") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 4) g.moved = true;
      if (g.moved && canEdit) {
        const p = toImg(e.clientX, e.clientY);
        setDragPin({ id: g.pinId!, x: clamp01(p.x), y: clamp01(p.y) });
      }
    } else if (g.kind === "draw") {
      const p = toImg(e.clientX, e.clientY);
      setDraft((d) => (d ? { ...d, b: p, pts: d.kind === "pen" ? [...d.pts, [p.x, p.y]] : d.pts } : d));
    }
  }
  function onUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    gesture.current = null;
    if (!size || !g) return;
    if (g.kind === "pin") {
      if (g.moved && dragPin && canEdit) {
        const d = dragPin;
        setDragPin(null);
        startT(async () => { await movePin(projectId, d.id, d.x, d.y); router.refresh(); });
      } else {
        setDragPin(null);
        setPopup({ kind: "task", id: g.pinId! });
      }
      return;
    }
    if (g.kind === "draw" && draft) {
      const d = draft;
      setDraft(null);
      const small = Math.hypot((d.b.x - d.a.x) * size.w, (d.b.y - d.a.y) * size.h) < 6 && d.kind !== "pen";
      if (small || (d.kind === "pen" && d.pts.length < 2)) return;
      const data = d.kind === "pen"
        ? { pts: d.pts.filter((_, i) => i % 2 === 0 || i === d.pts.length - 1).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]) }
        : { x1: d.a.x, y1: d.a.y, x2: d.b.x, y2: d.b.y };
      saveMark(d.kind, data as Mark["data"]);
      return;
    }
    // a plain click (no drag) in a click-tool
    if (g.kind === "pan" && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) {
      setPopup(null);
    }
  }
  function onClick(e: React.MouseEvent) {
    if (!size || !["pin", "text", "measure", "calibrate"].includes(tool)) return;
    if ((e.target as HTMLElement).closest(".pop")) return;
    const p = toImg(e.clientX, e.clientY);
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
    if (tool === "pin" && canEdit) setPopup({ kind: "new", at: p });
    else if (tool === "text" && canEdit) {
      const text = window.prompt(t("Text for the markup"));
      if (text) saveMark("text", { x: p.x, y: p.y, text });
    } else if (tool === "measure" || tool === "calibrate") {
      if (!measure || measure.b) { setMeasure({ a: p, b: null }); setMsg(null); return; }
      const b = p;
      setMeasure({ a: measure.a, b });
      const d = dist(measure.a, b);
      if (tool === "measure") {
        setMsg(scalePpu ? t("Length: {len} m", { len: (d / scalePpu).toLocaleString(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }) : t("Not calibrated yet. Use Set scale first. ({pct}% of the sheet width)", { pct: (d * 100).toLocaleString(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
      } else if (canEdit) {
        const v = window.prompt(t("Real length of that line in metres"));
        const m = v ? Number(v.replace(",", ".")) : NaN;
        if (m > 0) {
          startT(async () => { await setScale(projectId, sheetId, d / m); router.refresh(); });
          setMsg(t("Scale set: {m} m. Now measure anything on this sheet.", { m }));
          setTool("measure");
        }
      }
    }
  }
  function saveMark(kind: string, data: Mark["data"]) {
    setPending((p) => [...p, { id: -Date.now(), kind, color, data }]);
    startT(async () => { await addMarkup(projectId, sheetId, kind, data as Record<string, unknown>, color); router.refresh(); });
  }

  const all = useMemo(() => [...markups, ...pending], [markups, pending]);
  const px = (n: number | undefined, dim: "w" | "h") => (n ?? 0) * (dim === "w" ? size!.w : size!.h);
  const stroke = 3;

  function shape(m: Mark | { id: number; kind: string; color: string; data: Mark["data"] }, key: string | number, ghost = false) {
    const d = m.data;
    const common = { stroke: m.color, strokeWidth: stroke, fill: "none", vectorEffect: "non-scaling-stroke" as const, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, opacity: ghost ? 0.6 : 1 };
    const sel_ = sel === m.id ? { filter: "drop-shadow(0 0 3px #1f7ae0)" } : undefined;
    const attrs = { "data-mid": ghost ? undefined : m.id, style: { cursor: tool === "pan" ? "pointer" : undefined, pointerEvents: (tool === "pan" && !ghost ? "stroke" : "none") as "stroke" | "none", ...sel_ } };
    if (m.kind === "rect") {
      const x1 = px(d.x1, "w"), y1 = px(d.y1, "h"), x2 = px(d.x2, "w"), y2 = px(d.y2, "h");
      return <rect key={key} {...attrs} {...common} x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} />;
    }
    if (m.kind === "ellipse") {
      const x1 = px(d.x1, "w"), y1 = px(d.y1, "h"), x2 = px(d.x2, "w"), y2 = px(d.y2, "h");
      return <ellipse key={key} {...attrs} {...common} cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} />;
    }
    if (m.kind === "line" || m.kind === "arrow") {
      const x1 = px(d.x1, "w"), y1 = px(d.y1, "h"), x2 = px(d.x2, "w"), y2 = px(d.y2, "h");
      const ang = Math.atan2(y2 - y1, x2 - x1), hl = 16 / view.s;
      const head = m.kind === "arrow"
        ? `M${x2} ${y2} L${x2 - hl * Math.cos(ang - 0.45)} ${y2 - hl * Math.sin(ang - 0.45)} M${x2} ${y2} L${x2 - hl * Math.cos(ang + 0.45)} ${y2 - hl * Math.sin(ang + 0.45)}` : "";
      return <path key={key} {...attrs} {...common} d={`M${x1} ${y1} L${x2} ${y2} ${head}`} />;
    }
    if (m.kind === "pen") {
      const pts = (d.pts ?? []).map(([x, y]) => `${x * size!.w} ${y * size!.h}`);
      return <path key={key} {...attrs} {...common} d={`M${pts.join(" L")}`} />;
    }
    if (m.kind === "text") {
      return <text key={key} {...attrs} x={px(d.x, "w")} y={px(d.y, "h")} fill={m.color} fontSize={18 / view.s} fontWeight={700} fontFamily="Arial" style={{ ...attrs.style, pointerEvents: tool === "pan" ? "all" : "none", paintOrder: "stroke", stroke: "#fff", strokeWidth: 3 / view.s }}>{d.text}</text>;
    }
    return null;
  }

  const popTask = popup?.kind === "task" ? pins.find((p) => p.id === popup.id) : null;
  const pos = popup && size ? (popup.kind === "new" ? toScreen(popup.at) : popTask ? toScreen(dragPin?.id === popTask.id ? dragPin : popTask) : null) : null;
  const hints: Partial<Record<Tool, string>> = {
    pin: t("Click the plan where the task is"), rect: t("Drag to draw a rectangle"), ellipse: t("Drag to draw an ellipse"), line: t("Drag to draw a line"), arrow: t("Drag to draw an arrow"),
    text: t("Click to place text"), pen: t("Draw freehand"), measure: t("Click two points to measure"), calibrate: t("Click both ends of a known length"),
  };
  const T = (t: Tool, label: string, edit = false) => (
    <button key={t} className={`tbtn${tool === t ? " on" : ""}`} disabled={edit && !canEdit} onClick={() => { setTool(t); setPopup(null); setMeasure(null); setMsg(null); }}>{label}</button>
  );

  return (
    <div className="viewer">
      <div className="vtool noprint">
        {T("pan", t("✋ Select"))}{T("pin", t("📍 Add task"), true)}
        <span className="vsep" />
        {T("rect", "▭", true)}{T("ellipse", "◯", true)}{T("line", "╱", true)}{T("arrow", "➚", true)}{T("pen", "✎", true)}{T("text", "T", true)}
        <span className="vsep" />
        {canEdit && COLORS.map((c) => <button key={c} className={`sw${color === c ? " on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={t("Colour {c}", { c })} />)}
        <span className="vsep" />
        {T("measure", t("📏 Measure"))}{T("calibrate", t("Set scale"), true)}
        {sel !== null && canEdit && (
          <button className="tbtn" onClick={() => { const id = sel; setSel(null); setPending((p) => p.filter((m) => m.id !== id)); startT(async () => { await deleteMarkup(projectId, sheetId, id); router.refresh(); }); }}>{t("🗑 Delete markup")}</button>
        )}
        {canEdit && markups.length > 0 && (
          <button className="tbtn" onClick={() => { if (confirm(t("Remove every markup on this sheet?"))) startT(async () => { await clearMarkups(projectId, sheetId); router.refresh(); }); }}>{t("Clear markups")}</button>
        )}
        {ghostUrl && (
          <label className="row small" style={{ marginLeft: 8, gap: 6 }}>{t("Compare overlay")}
            <input type="range" min="0.1" max="1" step="0.05" value={ghostOpacity} onChange={(e) => setGhostOpacity(Number(e.target.value))} /></label>
        )}
        {msg && <span className="small" style={{ marginLeft: 8, fontWeight: 600 }}>{msg}</span>}
      </div>

      <div ref={box} className={`canvas${tool !== "pan" ? (tool === "pin" ? " pin" : " draw") : ""}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClick={onClick}>
        {props.isPdf ? (
          <iframe src={props.sheetUrl} style={{ width: "100%", height: "100%", border: 0 }} title={t("Plan PDF")} />
        ) : imageUrl && (
          <div className="stage" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, width: size?.w, height: size?.h }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={imgEl} className="plan" src={imageUrl} alt={t("Plan")} draggable={false} onLoad={(e) => { const i = e.currentTarget; setSize({ w: i.naturalWidth || 1400, h: i.naturalHeight || 800 }); }}
              style={{ width: size?.w, height: size?.h }} />
            {size && ghostUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="ghost" src={ghostUrl} alt="" style={{ width: size.w, height: size.h, opacity: ghostOpacity, filter: "sepia(1) hue-rotate(300deg) saturate(6)" }} />
            )}
            {size && (
              <svg className="marks" viewBox={`0 0 ${size.w} ${size.h}`}>
                {all.map((m) => shape(m, m.id))}
                {draft && shape({ id: -1, kind: draft.kind, color, data: draft.kind === "pen" ? { pts: draft.pts } : { x1: draft.a.x, y1: draft.a.y, x2: draft.b.x, y2: draft.b.y } }, "draft", true)}
                {measure && (
                  <g stroke="#0b0b0b" strokeWidth={2} vectorEffect="non-scaling-stroke">
                    <circle cx={px(measure.a.x, "w")} cy={px(measure.a.y, "h")} r={5 / view.s} fill="#fff" />
                    {measure.b && <><line x1={px(measure.a.x, "w")} y1={px(measure.a.y, "h")} x2={px(measure.b.x, "w")} y2={px(measure.b.y, "h")} vectorEffect="non-scaling-stroke" strokeDasharray="6 4" />
                      <circle cx={px(measure.b.x, "w")} cy={px(measure.b.y, "h")} r={5 / view.s} fill="#fff" /></>}
                  </g>
                )}
              </svg>
            )}
            {size && pins.map((p) => {
              const at = dragPin?.id === p.id ? dragPin : p;
              const c = statusOf(p.status).color;
              return (
                <div key={p.id} className="pinpt" style={{ left: at.x * size.w, top: at.y * size.h }}>
                  <a data-pin={p.id} title={`#${p.number} ${p.title}`} style={{ transform: `scale(${1 / view.s})`, outline: popup?.kind === "task" && popup.id === p.id ? "none" : undefined, cursor: canEdit ? "grab" : "pointer", pointerEvents: tool === "pan" ? "auto" : "none" }}>
                    <svg viewBox="0 0 26 34"><path d="M13 33C13 33 2 20 2 12.5 2 6.2 7 1.5 13 1.5S24 6.2 24 12.5C24 20 13 33 13 33z" fill={c} stroke="#fff" strokeWidth="2" /></svg>
                    <span>{p.number}</span>
                  </a>
                </div>
              );
            })}
          </div>
        )}
        {!props.isPdf && !imageUrl && <div className="empty" style={{ margin: 40 }}>{t("This sheet has no file.")}</div>}

        {!props.isPdf && tool !== "pan" && hints[tool] && <div className="hint">{hints[tool]}</div>}
        {props.isPdf && <div className="hint" style={{ background: "rgba(214,52,58,.92)" }}>{t("PDF sheets can be viewed but not pinned. Upload the sheet as an image (PNG/JPG) to use pins and markups.")}</div>}
        <div className="legend noprint">{STATUSES.map((s) => <span key={s.key}><i style={{ background: s.color }} />{t(s.label)}</span>)}</div>
        {!props.isPdf && (
          <div className="zoomctl noprint">
            <button onClick={() => box.current && zoomAt(1.3, box.current.clientWidth / 2, box.current.clientHeight / 2)} aria-label={t("Zoom in")}>+</button>
            <button onClick={() => box.current && zoomAt(1 / 1.3, box.current.clientWidth / 2, box.current.clientHeight / 2)} aria-label={t("Zoom out")}>−</button>
            <button onClick={() => fit()} aria-label={t("Fit to screen")} style={{ fontSize: 12 }}>{t("Fit")}</button>
          </div>
        )}

        {pos && popup && (
          <div className="pop" style={{ left: Math.min(Math.max(8, pos.x + 14), (box.current?.clientWidth ?? 600) - 296), top: Math.min(Math.max(8, pos.y - 20), (box.current?.clientHeight ?? 500) - 300) }}
            onPointerDown={(e) => e.stopPropagation()}>
            {popup.kind === "new" ? (
              <form action={createTask} style={{ display: "grid", gap: 8 }}>
                <input type="hidden" name="project_id" value={projectId} />
                <input type="hidden" name="sheet_id" value={sheetId} />
                <input type="hidden" name="pin_x" value={popup.at.x} />
                <input type="hidden" name="pin_y" value={popup.at.y} />
                <input type="hidden" name="back" value={`/projects/${projectId}/plans/${sheetId}`} />
                <input type="hidden" name="stay" value="1" />
                <b>{t("New task on this plan")}</b>
                <input name="title" placeholder={t("Task name (#tag @person)")} required autoFocus />
                <div className="row">
                  <select name="status" defaultValue="p2" style={{ flex: 1 }}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{t(s.label)}</option>)}</select>
                  <select name="category_id" defaultValue="" style={{ flex: 1 }}><option value="">{t("Category")}</option>{props.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </div>
                <select name="assignee_id" defaultValue=""><option value="">{t("Unassigned")}</option>{props.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <select name="location_id" defaultValue=""><option value="">{t("Location")}</option>{props.locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.name}</option>)}</select>
                <input type="date" name="end_date" title={t("Due date")} />
                <div className="row"><button>{t("Create")}</button><button type="button" className="ghost" onClick={() => setPopup(null)}>{t("Cancel")}</button></div>
              </form>
            ) : popTask ? (
              <div style={{ display: "grid", gap: 8 }}>
                <div><span className="muted">#{popTask.number}</span> <b>{popTask.title}</b></div>
                <div className="row"><span className="status" style={{ borderColor: statusOf(popTask.status).color, color: statusOf(popTask.status).color }}><i style={{ background: statusOf(popTask.status).color }} />{t(statusOf(popTask.status).label)}</span>
                  {popTask.assignee && <span className="muted small">{popTask.assignee}</span>}</div>
                <div className="row"><Link className="btn sm" href={`/projects/${projectId}/tasks/${popTask.id}`}>{t("Open task")}</Link><button className="ghost sm" onClick={() => setPopup(null)}>{t("Close")}</button></div>
                {canEdit && <span className="muted small">{t("Drag the pin to move it.")}</span>}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
