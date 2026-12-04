"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLanguage } from "@/app/actions/lang";
import { useT } from "@/lib/i18n/client";
import type { Lang } from "@/lib/i18n/core";

/** EN | PT switch. Saves the choice and redraws the current page in that language. */
export function LangSwitch({ light }: { light?: boolean }) {
  const { lang } = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (l: Lang) => {
    if (l !== lang) start(async () => { await setLanguage(l); router.refresh(); });
  };
  return (
    <span className={`langsw${light ? " light" : ""}`} role="group" aria-label="Language">
      {([["en", "English"], ["pt", "Português"]] as const).map(([k, name]) => (
        <button key={k} type="button" className={k === lang ? "on" : ""} disabled={pending} title={name} onClick={() => pick(k)}>{k.toUpperCase()}</button>
      ))}
    </span>
  );
}
