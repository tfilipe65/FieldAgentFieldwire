import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { BRAND } from "@/lib/brand";

// Everything except the login page needs a signed-in session cookie.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // the login page and the logo it shows (also the browser tab icon) are open to everyone, and so are the files a
  // browser needs to offer "Install app" (manifest, its icons, the service worker): they hold no data
  if (pathname === "/login" || pathname.startsWith("/api/offsider/") || pathname === "/logo.png" || pathname === "/icon.png" || pathname.startsWith("/_preview/")
    || pathname === "/healthz" || pathname === "/manifest.webmanifest" || pathname === "/sw.js" || pathname === "/apple-icon.png" || pathname === "/pwa-192.png" || pathname === "/pwa-512.png") return NextResponse.next();
  const token = req.cookies.get(BRAND.cookie)?.value;
  let ok = false;
  if (token) {
    try { await jwtVerify(token, new TextEncoder().encode(process.env.AUTH_SECRET)); ok = true; } catch {}
  }
  if (ok) return NextResponse.next();
  if (pathname.startsWith("/files/")) return new NextResponse("Not signed in", { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
