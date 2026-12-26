import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests use the isolated `qa-test` branch, never `qa` or `production`.
// Loaded here so worker processes inherit it. Existing env vars are not overridden.
try {
  process.loadEnvFile(".env.test.local");
} catch {}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Integration tests share one database branch; run files sequentially.
    fileParallelism: false,
    // Generous: from a developer laptop each query can be ~300 ms away from Neon us-east-2.
    // One demo copy is about 470 of them, one after the other.
    testTimeout: 600_000,
    hookTimeout: 300_000,
  },
});
