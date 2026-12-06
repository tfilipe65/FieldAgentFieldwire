"use client";
import { useState } from "react";

/** A small arrow after a trade's name on the Budget page: down shows the lines under the trade (the rows of the same tbody), up hides them. */
export function LineToggle({ openLabel, closeLabel }: { openLabel: string; closeLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className="link noprint" style={{ marginLeft: 8, font: "inherit", fontSize: 24, lineHeight: 1, verticalAlign: "middle", padding: "0 4px" }} aria-expanded={open} title={open ? closeLabel : openLabel} aria-label={open ? closeLabel : openLabel}
      onClick={(e) => {
        const next = !open;
        e.currentTarget.closest("tbody")?.classList.toggle("open", next);
        setOpen(next);
      }}>
      {open ? "▴" : "▾"}
    </button>
  );
}
