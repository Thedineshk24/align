import { defineConfig, devices } from "@playwright/test";
import { assertDisposableDatabase } from "./tests/db-guard";

// .env.test.local supplies the qa-test database and .env.local everything it leaves out, such as SEED_PASSWORD.
// Loaded here so the web server and the specs both see them; values are never printed.
for (const file of [".env.test.local", ".env.local"])
  try {
    process.loadEnvFile(file);
  } catch {}
assertDisposableDatabase();

const PORT = Number(process.env.E2E_PORT ?? 3100);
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
    // Off when a server is already running there on purpose (see docs/testing.md).
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Better Auth must know the origin it is served from (port 3100, not the .env.local default).
    // The public pages are tested too, whatever this computer has turned on.
    env: { ...process.env, BETTER_AUTH_URL: BASE_URL, DEMO_MODE: "true", PUBLIC_SIGNUP: "true", AUTH_PASSWORD_LOGIN: "true" } as Record<string, string>,
  },
});
