import { refNumber } from "./refs";

/** Line breaks, tabs and invisible characters, including those that reverse the text after them. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Parses an absolute https URL; returns null for anything else (javascript:, http:, relative…).
 * "https:figma.com" is refused too: URL() repairs it, but as a link it opens a page of this app.
 */
function httpsUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!/^https:\/\/[^/\\]/i.test(text) || HIDDEN.test(text)) return null;
  try {
    const u = new URL(text);
    return u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/**
 * For design and screenshot links. A design may live in any tool, so any https address is accepted.
 * Addresses with a user name or password are refused: "https://figma.com@evil.example" looks like
 * Figma but is not.
 */
export function isDesignUrl(raw: string): boolean {
  const u = httpsUrl(raw);
  return Boolean(u && !u.username && !u.password);
}

const DESIGN_TOOLS: Record<string, string> = {
  "figma.com": "Figma",
  "claude.ai": "Claude",
  "chatgpt.com": "ChatGPT",
};

/** Where a design link opens: the tool's name for exact known hosts, otherwise the real host. */
export function designSource(raw: string): string {
  const host = httpsUrl(raw)?.hostname.replace(/^www\./, "");
  return host ? (DESIGN_TOOLS[host] ?? host) : "link";
}

/**
 * Accepts Azure DevOps work item URLs and returns the numeric id:
 *   https://dev.azure.com/{org}/{project}/_workitems/edit/{id}
 *   https://{org}.visualstudio.com/{project}/_workitems/edit/{id}
 */
export function parseAdoWorkItemUrl(raw: string): number | null {
  const u = httpsUrl(raw);
  if (!u) return null;
  if (u.hostname !== "dev.azure.com" && !u.hostname.endsWith(".visualstudio.com")) return null;
  const m = u.pathname.match(/\/_workitems\/edit\/(\d+)\/?$/);
  return m ? refNumber(m[1]) : null;
}

/** The organisation in a work item URL. Numbers are only unique within one. */
export function adoOrganisation(raw: string): string {
  const u = httpsUrl(raw);
  if (!u) return "";
  const old = u.hostname.match(/^(.+)\.visualstudio\.com$/);
  return (old ? old[1] : u.pathname.split("/")[1]).toLowerCase();
}
