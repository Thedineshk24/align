const MAX = 2_147_483_647; // the largest number the database column holds

/** The number in "REQ-12", "req-12" or "12"; null for anything that cannot be a requirement or change number. */
export function refNumber(raw: string): number | null {
  const m = raw.trim().match(/^(?:REQ-)?(\d+)$/i);
  const n = m ? Number(m[1]) : 0;
  return n > 0 && n <= MAX ? n : null;
}
