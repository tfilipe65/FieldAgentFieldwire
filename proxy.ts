import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { BRAND } from "@/lib/brand";

// Everything except the login page needs a signed-in session cookie.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // the login page and the logo it shows (also the browser tab icon) are open to everyone
  if (pathname === "/login" || pathname.startsWith("/api/offsider/") || pathname === "/logo.png" || pathname === "/icon.png" || pathname.startsWith("/_preview/")) return NextResponse.next();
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
