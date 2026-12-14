import { q } from "@/lib/db";

// "Is the server up and is its database open?" Used by the deploy script after a restart (and by anyone watching the
// service). Open to everyone, tells nothing but the version.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await q("SELECT 1");
    return new Response(`ok ${process.env.NEXT_PUBLIC_APP_VERSION ?? ""}\n`, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch {
    return new Response("database not ready\n", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
