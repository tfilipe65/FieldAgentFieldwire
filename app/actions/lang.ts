"use server";
import { cookies } from "next/headers";
import { LANG_COOKIE, normLang } from "@/lib/i18n/core";

/** Remembers the language on this browser or phone (a cookie, no sign-in needed, so the login page can switch too). */
export async function setLanguage(lang: string) {
  (await cookies()).set(LANG_COOKIE, normLang(lang), { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
