// Translation core, safe on the server and in the browser.
// The English text IS the key: t("Save changes") returns the Portuguese text when the language is Portuguese and
// the same English text otherwise (or when a translation is missing). Portuguese texts live in lib/i18n/pt/*.ts.
import { PT } from "./pt";

export type Lang = "en" | "pt";
export const LANG_COOKIE = "lang";
export const normLang = (v: unknown): Lang => (v === "pt" ? "pt" : "en");
/** The browser locale tag for dates, months and numbers. */
export const localeTag = (l: Lang) => (l === "pt" ? "pt-PT" : "en-GB");
export type Vars = Record<string, string | number>;
export type TFn = (key: string, vars?: Vars) => string;

const warned = new Set<string>();
export function translate(lang: Lang, key: string, vars?: Vars): string {
  let s = key;
  if (lang === "pt") {
    const v = PT[key];
    if (v !== undefined) s = v;
    else if (typeof window === "undefined" && process.env.NODE_ENV !== "production" && !warned.has(key)) {
      warned.add(key);
      console.warn("[i18n] no Portuguese text for:", key);
    }
  }
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`)) : s;
}
export const makeT = (lang: Lang): TFn => (key, vars) => translate(lang, key, vars);
