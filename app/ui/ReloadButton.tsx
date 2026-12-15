"use client";
import { useT } from "@/lib/i18n/client";

/** Reloads the page. Windows of the installed app have no browser reload button. */
export function ReloadButton() {
  const { t } = useT();
  return <button type="button" className="ghost sm" onClick={() => location.reload()} title={t("Reload")} aria-label={t("Reload")}>⟳</button>;
}
