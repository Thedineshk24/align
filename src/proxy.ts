import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

const decodable = (path: string) => {
  try {
    return Boolean(decodeURIComponent(path));
  } catch {
    return false;
  }
};

// Optimistic check only: redirects visitors without a session cookie to /login.
// Every page and server action still verifies the session and permissions itself.
export function proxy(request: NextRequest) {
  // A broken escape such as "%E0%A4%A" makes Next.js itself fail on dynamic pages: show Not found instead.
  if (!decodable(request.nextUrl.pathname)) return NextResponse.rewrite(new URL("/not-found", request.url));
  if (!getSessionCookie(request)) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api/auth|_next/static|_next/image|favicon.ico).*)"],
};
