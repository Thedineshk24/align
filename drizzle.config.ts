import { defineConfig } from "drizzle-kit";

// Migrations use the direct (non-pooled) connection, per Neon guidance.
// `.env.local` is written by `neon env pull` for the linked branch (see `.neon`).
try {
  process.loadEnvFile(".env.local");
} catch {
  // Hosts and CI provide env vars directly.
}

const url = process.env.DATABASE_URL_UNPOOLED?.replace("sslmode=require", "sslmode=verify-full");
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");
// Never print the URL; the endpoint id + branch name are enough to verify the target.
console.error(`[drizzle] target endpoint ${new URL(url).hostname.split(".")[0]} (branch ${process.env.NEON_BRANCH ?? "?"})`);

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
  strict: true,
});
