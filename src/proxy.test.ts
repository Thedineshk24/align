import { getRedirectUrl, getRewrittenUrl, unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

const ORIGIN = "https://align.test";
function visit(path: string, { cookie = false, method = "GET", demo = false, signup = false } = {}) {
  vi.stubEnv("DEMO_MODE", String(demo));
  vi.stubEnv("PUBLIC_SIGNUP", String(signup));
  vi.stubEnv("AUTH_PASSWORD_LOGIN", "true");
  vi.stubEnv("MICROSOFT_CLIENT_ID", "");
  const res = proxy(new NextRequest(ORIGIN + path, { method, headers: cookie ? { cookie: "better-auth.session_token=old.value" } : {} }));
  const to = getRewrittenUrl(res) ?? getRedirectUrl(res);
  return to ? `${getRewrittenUrl(res) ? "shows" : "goes to"} ${to.replace(ORIGIN, "")}` : "opens";
}
afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  it("shows the landing page at / to visitors when the demo is on", () => {
    expect(visit("/", { demo: true })).toBe("shows /welcome");
    expect(visit("/", { demo: true, cookie: true })).toBe("opens");
    expect(visit("/welcome", { demo: true })).toBe("opens");
    expect(visit("/welcome", { demo: true, cookie: true })).toBe("opens");
  });

  it("lets the button on an open landing page work after a demo started in another tab", () => {
    expect(visit("/", { demo: true, cookie: true, method: "POST" })).toBe("shows /welcome");
  });

  it("has no landing page and no demo pages when the demo is off", () => {
    expect(visit("/")).toBe("goes to /login?next=%2F");
    for (const path of ["/welcome", "/demo/hour", "/demo/day"])
      for (const cookie of [false, true]) expect(visit(path, { cookie }), path).toBe("shows /not-found");
  });

  it("opens the pages about a full demo when it is on", () => {
    expect(visit("/demo/day", { demo: true })).toBe("opens");
  });

  it("has a sign-up page only when sign-up is on", () => {
    expect(visit("/signup", { signup: true })).toBe("opens");
    expect(visit("/signup", { demo: true })).toBe("shows /not-found");
  });

  it("still sends visitors without a session to sign-in everywhere else", () => {
    for (const path of ["/inbox", "/requirements/REQ-1?tab=history", "/settings/members", "/welcomes", "/signup/x", "/demo"])
      expect(visit(path, { demo: true, signup: true }), path).toBe(`goes to /login?next=${encodeURIComponent(path)}`);
    expect(visit("/inbox", { cookie: true, demo: true })).toBe("opens");
  });

  it("never lets a shared cache keep an answer that depends on the session", () => {
    vi.stubEnv("DEMO_MODE", "true");
    for (const path of ["/", "/inbox"]) {
      const res = proxy(new NextRequest(ORIGIN + path));
      expect(res.headers.get("cache-control"), path).toBe("private, no-store");
    }
  });

  it("shows Not found for a broken escape", () => {
    expect(visit("/%E0%A4%A", { demo: true })).toBe("shows /not-found");
  });

  it("runs on the new pages", () => {
    for (const url of ["/", "/welcome", "/signup", "/demo/hour"]) expect(matches({ config, nextConfig: {}, url }), url).toBe(true);
    expect(matches({ config, nextConfig: {}, url: "/login" })).toBe(false);
  });
});
