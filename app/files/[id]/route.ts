import fs from "fs";
import path from "path";
import { currentUser, roleOn } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { filesDir } from "@/lib/data-dir";
import { getT } from "@/lib/i18n/server";

// Serves an uploaded file to a signed-in user who is on the project it belongs to.
export async function GET(req: Request, ctx: RouteContext<"/files/[id]">) {
  const { t } = await getT();
  const u = await currentUser();
  if (!u) return new Response(t("Not signed in"), { status: 401 });
  const { id } = await ctx.params;
  const f = await q1<{ project_id: number; stored_name: string; mime: string; original_name: string }>(
    "SELECT project_id, stored_name, mime, original_name FROM files WHERE id = $1", [Number(id)]);
  if (!f) return new Response(t("Not found"), { status: 404 });
  if (!(await roleOn(u, f.project_id))) return new Response(t("Forbidden"), { status: 403 });
  const p = path.join(filesDir(), f.stored_name);
  if (!fs.existsSync(p)) return new Response(t("File missing"), { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  const inline = !download && (f.mime.startsWith("image/") || f.mime === "application/pdf");
  return new Response(new Uint8Array(fs.readFileSync(p)), {
    headers: {
      "Content-Type": inline ? f.mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`,
      // an SVG opened on its own page must never run scripts; as an <img> it never does anyway
      ...(f.mime === "image/svg+xml" ? { "Content-Security-Policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'" } : {}),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
