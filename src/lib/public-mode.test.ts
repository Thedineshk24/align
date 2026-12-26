import { afterEach, describe, expect, it, vi } from "vitest";
import { demoMode, signupOpen, visitorAddress } from "./public-mode";

afterEach(() => vi.unstubAllEnvs());

describe("public mode", () => {
  it("is off unless it is turned on in so many words", () => {
    for (const v of ["", "false", "1", "TRUE"]) {
      vi.stubEnv("DEMO_MODE", v);
      expect(demoMode()).toBe(false);
    }
    vi.stubEnv("DEMO_MODE", "true");
    expect(demoMode()).toBe(true);
  });

  it("opens sign-up only with password sign-in and without Microsoft sign-in", () => {
    vi.stubEnv("PUBLIC_SIGNUP", "true");
    vi.stubEnv("AUTH_PASSWORD_LOGIN", "false");
    vi.stubEnv("MICROSOFT_CLIENT_ID", "");
    expect(signupOpen()).toBe(false);
    vi.stubEnv("AUTH_PASSWORD_LOGIN", "true");
    expect(signupOpen()).toBe(true);
    vi.stubEnv("MICROSOFT_CLIENT_ID", "some-id");
    expect(signupOpen()).toBe(false);
  });

  it("uses no address unless the owner names the header", () => {
    vi.stubEnv("CLIENT_IP_HEADER", "");
    expect(visitorAddress(new Headers({ "x-forwarded-for": "203.0.113.9" }))).toBeNull();
  });

  it.each([
    ["203.0.113.9", "203.0.113.9"],
    ["203.0.113.9:46532", "203.0.113.9"],
    ["1.1.1.1, 203.0.113.9", "203.0.113.9"], // the first one can be made up by the visitor
    ["::ffff:203.0.113.9", "203.0.113.9"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:db8:1:2:aaaa:4:5:6:46532", "2001:db8:1:2"],
    ["[2001:DB8:1:2::7]:443", "2001:db8:1:2"],
    ["nonsense", null],
    ["", null],
  ])("reads %j as %j", (value, address) => {
    vi.stubEnv("CLIENT_IP_HEADER", "X-Viewer");
    expect(visitorAddress(new Headers({ "x-viewer": value }))).toBe(address);
  });
});
