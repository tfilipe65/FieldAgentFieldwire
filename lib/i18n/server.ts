import "server-only";
import { cookies } from "next/headers";
import { LANG_COOKIE, localeTag, makeT, normLang, type Lang, type TFn } from "./core";

/** The language this browser chose (cookie), English until it picks Portuguese. */
export async function getLang(): Promise<Lang> {
  return normLang((await cookies()).get(LANG_COOKIE)?.value);
}

/** For server components and server actions: `const { t, tag } = await getT();` */
export async function getT(): Promise<{ lang: Lang; tag: string; t: TFn }> {
  const lang = await getLang();
  return { lang, tag: localeTag(lang), t: makeT(lang) };
}
