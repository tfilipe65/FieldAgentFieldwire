"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { localeTag, makeT, type Lang, type TFn } from "./core";

const Ctx = createContext<Lang>("en");

/** Wraps the whole app (see app/layout.tsx) so client components know the language. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <Ctx.Provider value={lang}>{children}</Ctx.Provider>;
}

/** For client components: `const { t, tag } = useT();` */
export function useT(): { lang: Lang; tag: string; t: TFn } {
  const lang = useContext(Ctx);
  return useMemo(() => ({ lang, tag: localeTag(lang), t: makeT(lang) }), [lang]);
}
