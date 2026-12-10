import { currentUser, roleOn } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { getFileStream } from "@/lib/storage";
import { getT } from "@/lib/i18n/server";

// Serves an uploaded file to a signed-in user who is on the project it belongs to.
// The bytes come from the configured storage (local folder, or a private Azure container) and are streamed through here:
// the browser never gets a link into the storage itself.
export async function GET(req: Request, ctx: RouteContext<"/files/[id]">) {
  const { t } = await getT();
  const u = await currentUser();
  if (!u) return new Response(t("Not signed in"), { status: 401 });
  const { id } = await ctx.params;
  const f = await q1<{ project_id: number; stored_name: string; mime: string; original_name: string }>(
    "SELECT project_id, stored_name, mime, original_name FROM files WHERE id = $1", [Number(id)]);
  if (!f) return new Response(t("Not found"), { status: 404 });
  if (!(await roleOn(u, f.project_id))) return new Response(t("Forbidden"), { status: 403 });
  let file: Awaited<ReturnType<typeof getFileStream>>;
  try { file = await getFileStream(f.stored_name); }
  catch (e) {
    console.error((e as Error).message);
    return new Response(t("File storage is not reachable. Try again in a moment, or tell the administrator."), { status: 502 });
  }
  if (!file) return new Response(t("File missing"), { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  const inline = !download && (f.mime.startsWith("image/") || f.mime === "application/pdf");
  return new Response(file.body, {
    headers: {
      "Content-Type": inline ? f.mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`,
      ...(file.size != null ? { "Content-Length": String(file.size) } : {}),
      // an SVG opened on its own page must never run scripts; as an <img> it never does anyway
      ...(f.mime === "image/svg+xml" ? { "Content-Security-Policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'" } : {}),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
