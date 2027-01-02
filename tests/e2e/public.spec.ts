import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";

const HEADLINE = "You built what was agreed. Then it changed, and nobody told you.";
const HOME = `http://localhost:${process.env.E2E_PORT ?? 3100}/`;
const bar = (page: Page) => page.getByRole("region", { name: "Demo" });
const tryDemo = (page: Page) => page.getByRole("button", { name: "Try the demo" }).first().click();
const switchTo = (page: Page, name: string) => bar(page).getByRole("button", { name: new RegExp(`^${name}\\b`) }).click();

async function startDemo(page: Page) {
  await page.goto("/");
  await tryDemo(page);
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(bar(page)).toContainText("You are Bo, backend developer");
}
async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}
const visitor = async (browser: Browser, options = {}) => (await browser.newContext({ baseURL: HOME, ...options })).newPage();

test("the landing page says what Align is, also without JavaScript", async ({ browser }) => {
  const page = await visitor(browser, { javaScriptEnabled: false });
  const res = await page.goto("/");
  expect(res!.status()).toBe(200);
  await expect(page).toHaveURL(HOME);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  await expect(page.locator("del").first()).toContainText("7");
  await expect(page.locator("ins").first()).toContainText("14");
  for (const step of ["Agree", "Change", "Confirm"]) await expect(page.getByRole("heading", { name: step, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index/);

  await tryDemo(page);
  await expect(page).toHaveURL(/\/inbox$/);
  // The app itself needs JavaScript, as before. What matters here is that the button opened a demo.
  await expect(page.getByText("You are Bo, backend developer")).toBeAttached();
});

test("a visitor tries the demo as all four people", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await startDemo(page);
  const ack = page.getByRole("listitem").filter({ hasText: "REQ-1 v2: Workshop refunds" });
  await expect(ack.locator("del")).toContainText("7");
  await expect(ack.locator("ins")).toContainText("14");
  await ack.getByRole("button", { name: "Acknowledge" }).click();
  await expect(page.getByRole("heading", { name: "Acknowledge (0)" })).toBeVisible();

  await switchTo(page, "Priya");
  await expect(bar(page)).toContainText("You are Priya, product owner");
  await page.getByRole("link", { name: /Workshop capacity/ }).first().click();
  await page.getByLabel("Decision note").fill("Speakers need a seat.");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Accept change" }).click();
  await expect(page.getByText("Accepted", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  await switchTo(page, "Quinn");
  await expect(bar(page)).toContainText("You are Quinn, tester");
  await expect(page.getByText("What should happen when someone books one day before?")).toBeVisible();

  await switchTo(page, "Admin");
  await expect(page).toHaveURL(/\/settings\/members$/);
  await expect(page.getByLabel("Work email")).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill("Uma");
  await page.getByRole("group", { name: "Roles" }).getByLabel("ux").check();
  await page.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByText("Added. Add them to a project below")).toBeVisible();
  await switchTo(page, "Uma");
  await expect(bar(page)).toContainText("You are Uma, designer");
  expect(errors).toEqual([]);
});

test("another visitor sees none of it, and going back to the start keeps the demo", async ({ page, browser }) => {
  await startDemo(page);
  await page.getByRole("button", { name: "Acknowledge" }).first().click();
  await expect(page.getByRole("heading", { name: "Acknowledge (0)" })).toBeVisible();

  const other = await visitor(browser);
  await startDemo(other);
  await expect(other.getByRole("heading", { name: "Acknowledge (1)" })).toBeVisible();

  await page.goto("/");
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByRole("heading", { name: "Acknowledge (0)" })).toBeVisible();

  await bar(page).getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("heading", { name: "Acknowledge (1)" })).toBeVisible();
  await bar(page).getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/login/);
});

test("the button works in a second tab that was opened before the demo started", async ({ page, context }) => {
  const second = await context.newPage();
  await second.goto("/");
  await startDemo(page);
  await page.getByRole("button", { name: "Acknowledge" }).first().click();
  await expect(page.getByRole("heading", { name: "Acknowledge (0)" })).toBeVisible();
  await tryDemo(second);
  await expect(second).toHaveURL(/\/inbox$/);
  await expect(second.getByRole("heading", { name: "Acknowledge (0)" })).toBeVisible(); // the same demo
});

test("an old session leads to the landing page, not into a loop", async ({ page, context }) => {
  await context.addCookies([{ name: "better-auth.session_token", value: "old.value", url: HOME }]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  await tryDemo(page);
  await expect(page).toHaveURL(/\/inbox$/);
});

test("the page about a full demo leads back", async ({ page }) => {
  for (const [path, text] of [["/demo/hour", "Try again in an hour."], ["/demo/day", "tomorrow"], ["/demo/failed", "could not start"]]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toContainText(text);
    await page.getByRole("link", { name: "Go back" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);
  }
  expect((await page.goto("/demo/other"))!.status()).toBe(404);
});

for (const colorScheme of ["light", "dark"] as const)
  test(`fits a small phone and works by keyboard (${colorScheme})`, async ({ browser }) => {
    const page = await visitor(browser, { viewport: { width: 320, height: 640 }, colorScheme });
    await page.goto("/");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `tests/e2e/screenshots/landing-phone-${colorScheme}.png`, fullPage: true });
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      names.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""));
    }
    expect(names).toEqual(["Skip to content", "Sign in", "Try the demo", "Create an organization"]);
    await page.getByRole("button", { name: "Try the demo" }).first().focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole("heading", { name: "Acknowledge (1)" })).toBeVisible();
    await noSidewaysScroll(page);
    await bar(page).getByText("Switch person").click();
    await switchTo(page, "Quinn");
    await expect(bar(page)).toContainText("You are Quinn");
    await page.screenshot({ path: `tests/e2e/screenshots/demo-phone-${colorScheme}.png` });
    await noSidewaysScroll(page);
  });

for (const path of ["/signup", "/login"])
  test(`${path} has the landing page's header and footer`, async ({ browser }) => {
    const page = await visitor(browser, { viewport: { width: 320, height: 640 } });
    await page.goto(path);
    const header = page.getByRole("banner");
    await expect(header.getByRole("button", { name: "Try the demo" })).toBeVisible();
    await expect(page.getByRole("contentinfo")).toContainText("Made for the AWS Amplify your Ideas Competition");
    await noSidewaysScroll(page);
    await header.getByRole("link", { name: "Align" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);

    await page.goto(path);
    await tryDemo(page);
    await expect(bar(page)).toContainText("You are Bo");
  });

test("someone creates an organization and gets to the first agreed requirement", async ({ page, browser }) => {
  const email = `ada-${randomUUID().slice(0, 8)}@example.test`;
  const password = `test-${randomUUID()}`;
  await page.goto("/");
  await page.getByRole("link", { name: "Create an organization" }).first().click();
  const fill = async (p: Page) => {
    await p.getByLabel("Organization name").fill("Northside Events");
    await p.getByLabel("Your name").fill("Ada");
    await p.getByLabel("Work email").fill(email);
    await p.getByLabel("Password").fill(password);
    await p.getByRole("button", { name: "Create organization" }).click();
  };
  await fill(page);
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByText("No projects yet. Create the first one below.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);

  await page.getByLabel("Key").fill("EVT");
  await page.getByLabel("Name", { exact: true }).fill("Events");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("link", { name: /Events/ }).first().click();
  await expect(page.getByRole("heading", { name: /Events/ }).first()).toBeVisible();

  const other = await visitor(browser);
  await other.goto("/signup");
  await fill(other);
  await expect(other.getByRole("alert").filter({ hasText: "An account with this email already exists. Sign in instead." })).toBeVisible();
  await expect(other.getByLabel("Organization name")).toHaveValue("Northside Events");

  await other.getByRole("link", { name: "Sign in" }).click();
  await other.getByLabel("Email", { exact: true }).fill(email);
  await other.getByLabel("Password", { exact: true }).fill(password);
  await other.getByRole("button", { name: "Sign in with password" }).click();
  await expect(other).toHaveURL(/\/inbox$/);
});
