import { defineConfig, devices } from "@playwright/test";

// .env.local supplies SEED_PASSWORD and the Neon qa branch. Loaded here so the
// web server and the specs both see it; values are never printed.
try {
  process.loadEnvFile(".env.local");
} catch {}

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  // Each Neon query is ~280 ms from this machine and dev compiles are slow: be generous.
  timeout: 5 * 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Better Auth must know the origin it is served from (port 3100, not the .env.local default).
    env: { ...process.env, BETTER_AUTH_URL: BASE_URL } as Record<string, string>,
  },
});
