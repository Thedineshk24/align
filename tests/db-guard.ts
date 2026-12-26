const isLocal = (url: string | undefined) => Boolean(url) && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url!).hostname);

/** Browser tests and sample data write a lot: only the qa-test branch or a database on this computer, never `qa` or `production`. */
export function assertDisposableDatabase() {
  if (process.env.NEON_BRANCH === "qa-test" || isLocal(process.env.DATABASE_URL)) return;
  throw new Error(`Refusing to run browser tests: NEON_BRANCH is "${process.env.NEON_BRANCH ?? ""}". Use "qa-test" or a database on this computer.`);
}

/** Refuses to run tests against anything but the dedicated qa-test Neon branch. */
export function assertTestDatabase() {
  if (process.env.NEON_BRANCH !== "qa-test") {
    throw new Error(`Refusing to run integration tests: NEON_BRANCH is "${process.env.NEON_BRANCH}", expected "qa-test".`);
  }
}
