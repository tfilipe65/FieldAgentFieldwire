// Reading FormData fields in server actions.
export const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim() || null;
export const n = (fd: FormData, k: string) => {
  const v = s(fd, k);
  if (v === null) return null;
  const x = Number(v.replace(/\s/g, "").replace(",", "."));
  return isFinite(x) ? x : null;
};
export const id = (fd: FormData, k: string) => { const v = n(fd, k); return v === null ? null : Math.trunc(v); };
export const ids = (fd: FormData, k: string) => fd.getAll(k).map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0);
export const safeBack = (b: string | null, fallback = "/") => (b && b.startsWith("/") && !b.startsWith("//") ? b : fallback);
export const withParam = (url: string, k: string, v: string) => `${url}${url.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(v)}`;
