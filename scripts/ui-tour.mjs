// Visual QA tour: signs in as a seeded user (password read from .env.local, never printed),
// screenshots every workspace page per viewport/theme, and reports console errors + horizontal overflow.
// Usage: node scripts/ui-tour.mjs <baseURL> <outDir> [email]
import { chromium } from "@playwright/test";
process.loadEnvFile(".env.local");
const [base = "http://localhost:3001", out = "ui", email = "priya@align.test"] = process.argv.slice(2);
const pages = ["/inbox", "/projects", "/projects/EVT", "/requirements", "/requirements/REQ-1", "/requirements/REQ-1?tab=history",
  "/requirements/REQ-1?tab=changes", "/requirements/REQ-1?tab=discussion", "/changes", "/changes/1", "/decisions", "/metrics", "/settings/members", "/nope-404"];
const modes = [
  { name: "desktop-light", viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  { name: "desktop-dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  { name: "mobile-light", viewport: { width: 390, height: 844 }, colorScheme: "light" },
];
const browser = await chromium.launch();
for (const m of modes) {
  const ctx = await browser.newContext({ viewport: m.viewport, colorScheme: m.colorScheme });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));
  await page.goto(base + "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.SEED_PASSWORD);
  await page.getByRole("button", { name: /sign in with password/i }).click();
  await page.waitForURL(/\/inbox/, { timeout: 60000 }).catch(async (e) => {
    console.log("login failed:", await page.locator("[role=alert]").allTextContents(), page.url());
    throw e;
  });
  for (const p of pages) {
    errors.length = 0;
    const res = await page.goto(base + p, { waitUntil: "networkidle", timeout: 90000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const file = `${out}/${m.name}${p.replace(/[/?=]/g, "_")}.png`;
    await page.screenshot({ path: file, fullPage: true });
    console.log(m.name, p, res?.status(), overflow > 0 ? `OVERFLOW ${overflow}px` : "", errors.length ? "ERR " + errors.join(" | ") : "");
  }
  await ctx.close();
}
await browser.close();
