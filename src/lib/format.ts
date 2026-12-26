const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const fmtDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Server-rendered timestamps are shown in UTC to avoid hydration mismatches. */
export const formatDateTime = (d: Date | null | undefined) => (d ? `${fmt.format(d)} UTC` : "—");
export const formatDate = (d: Date | null | undefined) => (d ? fmtDay.format(d) : "—");
/** Today's date where the day starts first (UTC+14): the latest date anybody can call "today". */
export const latestDay = (now = new Date()) => new Date(now.getTime() + 14 * 3600_000).toISOString().slice(0, 10);
export const reqRef = (n: number) => `REQ-${n}`;
export const crRef = (n: number) => `CR-${n}`;
export const humanize = (s: string) => s.replaceAll("_", " ");
