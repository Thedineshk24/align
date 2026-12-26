import { expect, test } from "@playwright/test";
import { EMAIL, signIn } from "./helpers";

test("unauthenticated visit to /inbox redirects to login", async ({ page }) => {
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByRole("button", { name: "Sign in with password" })).toBeVisible();
});

test("wrong password shows an error", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  // Deliberately wrong test value: the account exists, the password does not match.
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL.product);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-0000");
  // The per-IP sign-in limiter is shared with earlier runs; wait it out rather than misread its message.
  for (let attempt = 1; attempt <= 25; attempt++) {
    await page.getByRole("button", { name: "Sign in with password" }).click();
    const alert = page.getByRole("alert").filter({ hasText: /incorrect|Too many attempts/ });
    await expect(alert).toBeVisible();
    if (!(await alert.textContent())?.includes("Too many attempts")) break;
    await page.waitForTimeout(15_000);
  }
  await expect(page.getByRole("alert").filter({ hasText: "Email or password is incorrect." })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("valid login lands on /inbox", async ({ page }) => {
  await signIn(page, EMAIL.product);
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
});

test("non-admin cannot see /settings/members", async ({ page }) => {
  await signIn(page, EMAIL.product);
  await page.goto("/settings/members");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  await expect(page.getByText("Only administrators see this page")).toHaveCount(0);
});
