"use client";
import { useFormStatus } from "react-dom";
import { useT } from "@/lib/i18n/client";

/**
 * A form's submit button that shows work in progress: disabled while the server is busy (so a second click can't send
 * the same upload again) and, for a slow job such as turning a drawing into a PDF, says so, because a page that looks
 * idle for a minute reads as "nothing happens".
 */
export function PendingButton({ children, wait }: { children: React.ReactNode; wait: string }) {
  const { pending } = useFormStatus();
  const { t } = useT();
  return (
    <>
      <button disabled={pending} aria-busy={pending}>{pending ? <><span className="spin" aria-hidden /> {t("Working…")}</> : children}</button>
      {pending && <span className="muted small" role="status" style={{ flexBasis: "100%" }}>{wait}</span>}
    </>
  );
}
