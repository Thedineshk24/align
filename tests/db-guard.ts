/** Refuses to run tests against anything but the dedicated qa-test Neon branch. */
export function assertTestDatabase() {
  if (process.env.NEON_BRANCH !== "qa-test") {
    throw new Error(`Refusing to run integration tests: NEON_BRANCH is "${process.env.NEON_BRANCH}", expected "qa-test".`);
  }
}
