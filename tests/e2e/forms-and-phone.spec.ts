import { expect, test, type Page } from "@playwright/test";
import { EMAIL, signIn } from "./helpers";

const LONG = `https://claude.ai/public/artifacts/${"a1b2c3d4".repeat(25)}`;

/** How far the page's content reaches past the right edge of the screen, in pixels. */
const overflow = (page: Page) =>
  page.locator("#main").evaluate((m) => Math.max(m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - window.innerWidth));

const ready = async (page: Page, path: string) => {
  await page.goto(path);
  await page.locator('[aria-busy="true"]').first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  await expect(page.locator("#main h1")).toBeVisible();
};

async function newRequirement(page: Page, title: string) {
  await ready(page, "/projects/EVT/requirements/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Business rule", { exact: true }).fill(`The agreed prototype is ${LONG}`);
  await page.getByLabel("Acceptance criteria", { exact: true }).fill(`Matches ${LONG}`);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/requirements\/REQ-\d+$/, { timeout: 60_000 });
  return new URL(page.url()).pathname;
}

test("a refused form keeps what was typed, and an accepted one starts empty", async ({ page }) => {
  await signIn(page, EMAIL.product);
  await ready(page, "/projects/EVT/requirements/new");
  await page.getByLabel("Title", { exact: true }).fill("Kept title");
  await page.getByLabel("Business rule", { exact: true }).fill("A long rule nobody wants to type twice.");
  await page.getByLabel("Acceptance criteria", { exact: true }).fill("   "); // passes the browser's check, refused by the server
  const person = page.locator('input[name="stakeholderIds"]').first();
  await person.uncheck();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page.locator("#main").getByRole("alert")).toContainText("at least one acceptance criterion");
    await expect(page.getByRole("button", { name: "Create draft" })).toBeEnabled();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Kept title");
    await expect(page.getByLabel("Business rule", { exact: true })).toHaveValue("A long rule nobody wants to type twice.");
    await expect(person).not.toBeChecked();
  }

  // Forms that are meant to start again after saving still do.
  await page.getByLabel("Acceptance criteria", { exact: true }).fill("Now it is valid");
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/requirements\/REQ-\d+$/, { timeout: 60_000 });
  await ready(page, `${new URL(page.url()).pathname}?tab=discussion`);
  const question = page.getByLabel("Ask a question or raise a concern");
  await question.fill("Does this apply to free workshops?");
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator("#main li").getByText("Does this apply to free workshops?")).toBeVisible();
  await expect(question).toHaveValue("");
});

test("pages fit a phone screen", async ({ page }) => {
  await signIn(page, EMAIL.admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  const req = await newRequirement(page, `Prototype ${LONG}`.slice(0, 200));
  const baseline = await page.locator('a[href^="/changes/"]').first().getAttribute("href");
  // Long, unbroken text in every place that shows some: a design link, a work item, a question, a decision.
  await ready(page, baseline!);
  await page.getByRole("button", { name: "Add design link" }).click();
  await page.getByLabel("Label", { exact: true }).fill(LONG.slice(0, 200));
  await page.getByLabel("Design link", { exact: true }).fill(LONG);
  await page.getByLabel("Agreed version or name", { exact: true }).fill(LONG.slice(0, 200));
  await page.getByRole("button", { name: /^Save \(revision/ }).click();
  await expect(page.getByRole("button", { name: "Save (revision 2 → 3)" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Agree baseline" }).click();
  await expect(page.getByText("Accepted", { exact: true }).first()).toBeVisible();
  await ready(page, req);
  await page.getByText("Link a work item").click();
  await page.getByLabel("Work item URL", { exact: true }).fill(`https://dev.azure.com/contoso/Events/_workitems/edit/${Date.now() % 1e9}`);
  await page.getByLabel("Title (optional)", { exact: true }).fill(LONG.slice(0, 200));
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.getByText("Work item linked.")).toBeVisible();
  await page.getByRole("button", { name: "Requirement change", exact: true }).click();
  await page.waitForURL(/\/changes\/\d+\?edit=1$/, { timeout: 60_000 });
  const change = new URL(page.url()).pathname;
  await page.getByLabel("Why is this change needed?", { exact: true }).fill(LONG);
  await page.getByLabel("Business rule", { exact: true }).fill(`Now ${LONG}x`);
  await page.getByRole("button", { name: /^Save \(revision/ }).click();
  await expect(page.getByRole("button", { name: "Save (revision 2 → 3)" })).toBeVisible();
  await ready(page, `${req}?tab=discussion`);
  await page.getByLabel("Ask a question or raise a concern").fill(LONG);
  await page.getByRole("button", { name: "Post question" }).click();
  await expect(page.locator("#main li").getByText(LONG)).toBeVisible();
  await ready(page, "/projects/EVT");
  const feature = await page.locator('a[href*="/features/"]').first().getAttribute("href");

  const wide: string[] = [];
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const path of [
      "/inbox", "/projects", "/projects/EVT", feature!, "/projects/EVT/requirements/new", "/requirements", "/changes", baseline!, change,
      req, `${req}?tab=changes`, `${req}?tab=discussion`, `${req}?tab=history`, "/decisions", "/metrics", "/settings/members", "/settings/integrations",
    ]) {
      await ready(page, path);
      const px = await overflow(page);
      if (px > 0) wide.push(`${path} at ${width}: ${px} px too wide`);
    }
  }
  expect(wide).toEqual([]);
});

test("a requirement marked done says so and can be reopened", async ({ page }) => {
  await signIn(page, EMAIL.product);
  const path = await newRequirement(page, `Reopen ${Date.now().toString(36)}`);
  await ready(page, (await page.locator('a[href^="/changes/"]').first().getAttribute("href"))!);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Agree baseline" }).click();
  await expect(page.getByText("Accepted", { exact: true }).first()).toBeVisible();
  await ready(page, path);
  await page.getByRole("button", { name: "Mark development started" }).click();
  await page.getByRole("button", { name: "Mark done" }).click();
  await expect(page.locator("header").getByText("Done", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(page.locator("header").getByText("In development", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark done" })).toBeVisible();
});

test("too many sign-in attempts says how long to wait", async ({ page }) => {
  await page.route("**/api/auth/sign-in/email", (r) =>
    r.fulfill({ status: 429, headers: { "x-retry-after": "240" }, contentType: "application/json", body: '{"message":"Too many requests."}' }),
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL.product);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-0000");
  await page.getByRole("button", { name: "Sign in with password" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Too many attempts. Try again in 4 minutes." })).toBeVisible();
});
