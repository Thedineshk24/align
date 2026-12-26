/** The landing page and the demo exist only when the owner turns them on. A company's own installation leaves them off. */
export const demoMode = () => process.env.DEMO_MODE === "true";

/**
 * Anyone may create an organization. Needs password sign-in, and no Microsoft sign-in: a stranger could otherwise
 * sign up with someone's work address and receive that person's first Microsoft sign-in.
 */
export const signupOpen = () =>
  process.env.PUBLIC_SIGNUP === "true" && process.env.AUTH_PASSWORD_LOGIN === "true" && !process.env.MICROSOFT_CLIENT_ID;

/**
 * The visitor's network address, or null when the host gives none that can be trusted. CLIENT_IP_HEADER names a
 * header the host itself sets. In a list the last entry is the one the host added. One home or phone usually
 * has a whole IPv6 /64, so that counts as one address.
 */
export function visitorAddress(headers: Headers): string | null {
  const name = process.env.CLIENT_IP_HEADER?.trim();
  const value = name && headers.get(name)?.split(",").at(-1)?.trim().toLowerCase();
  if (!value) return null;
  const v4 = value.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/)?.[1];
  if (v4) return v4;
  const v6 = value.replace(/^\[/, "").split("::")[0].split(":").slice(0, 4).join(":");
  return /^[0-9a-f:]+$/.test(v6) ? v6 : null;
}
