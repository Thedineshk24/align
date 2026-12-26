import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { demoMode, signupOpen } from "@/lib/public-mode";

const decodable = (path: string) => {
  try {
    return Boolean(decodeURIComponent(path));
  } catch {
    return false;
  }
};

/** The answer depends on the session cookie, so a cache shared by visitors must not keep it. */
const unshared = (res: NextResponse) => {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
};

// Optimistic check only: redirects visitors without a session cookie to /login.
// Every page and server action still verifies the session and permissions itself.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const show = (path: string) => NextResponse.rewrite(new URL(path, request.url));
  // A broken escape such as "%E0%A4%A" makes Next.js itself fail on dynamic pages: show Not found instead.
  if (!decodable(pathname)) return show("/not-found");

  // Public pages, each only when the owner turned it on.
  if (pathname === "/signup") return signupOpen() ? NextResponse.next() : show("/not-found");
  if (pathname === "/welcome" || pathname.startsWith("/demo/")) return demoMode() ? NextResponse.next() : show("/not-found");
  const signedOut = !getSessionCookie(request);
  // A POST is the landing page's own button, pressed after a demo was started in another tab.
  if (pathname === "/" && demoMode() && (signedOut || request.method === "POST")) return unshared(show("/welcome"));

  if (signedOut) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return unshared(NextResponse.redirect(url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api/auth|_next/static|_next/image|favicon.ico).*)"],
};
