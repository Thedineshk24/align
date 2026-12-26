import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const EMAIL = {
  admin: "admin@align.test",
  product: "priya@align.test",
  ux: "uma@align.test",
  frontend: "felix@align.test",
  backend: "bo@align.test",
  qa: "quinn@align.test",
} as const;

export function seedPassword(): string {
  const pw = process.env.SEED_PASSWORD;
  if (!pw) throw new Error("SEED_PASSWORD is not set (expected in .env.local).");
  return pw;
}

/**
 * Signs in through the real login form and waits for the inbox.
 * Better Auth rate-limits sign-in per client; several users signing in from one machine
 * in quick succession get "Too many attempts". Back off and retry on that message only.
 */
export async function signIn(page: Page, email: string, password = seedPassword()) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  for (let attempt = 1; ; attempt++) {
    await page.getByRole("button", { name: "Sign in with password" }).click();
    const reached = await page.waitForURL(/\/inbox$/, { timeout: 15_000 }).then(
      () => true,
      () => false,
    );
    if (reached) return;
    const limited = await page.getByRole("alert").filter({ hasText: "Too many attempts" }).isVisible();
    if (!limited || attempt >= 6) {
      await page.waitForURL(/\/inbox$/, { timeout: 30_000 });
      return;
    }
    await page.waitForTimeout(15_000);
  }
}

/** Full-page screenshot under tests/e2e/screenshots/. */
export async function shot(page: Page, name: string) {
  const dir = path.resolve("tests/e2e/screenshots");
  mkdirSync(dir, { recursive: true });
  await page.waitForLoadState("load");
  // Pages stream in behind a Suspense skeleton (aria-busy); wait for the real content.
  await page.locator('[aria-busy="true"]').first().waitFor({ state: "detached", timeout: 60_000 }).catch(() => {});
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

/** Success message from an ActionForm (role=status). */
export const expectStatus = (page: Page, text: string) =>
  expect(page.getByRole("status").filter({ hasText: text })).toBeVisible();
