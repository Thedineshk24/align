import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { EMAIL, expectStatus, shot, signIn } from "./helpers";

// One end-to-end change lifecycle, driven through the UI by five users in separate browser contexts.
// Serial by design: each step depends on the state the previous user left behind.
test.describe.configure({ mode: "serial" });

const FIGMA_URL = "https://www.figma.com/design/AbC123/Pricing";

type Who = { context: BrowserContext; page: Page };

/**
 * After a proposal save the editor is keyed by revision and remounts, which drops the
 * "Saved revision N." message (app bug, see report). Assert the persisted state instead:
 * the save button now offers the next revision.
 */
const expectSavedRevision = (page: Page, saved: number) =>
  expect(page.getByRole("button", { name: `Save (revision ${saved} → ${saved + 1})` })).toBeVisible();

/**
 * One signed-in storage state per user, reused across runs (sessions last 7 days). This keeps
 * sign-ins under the server's sign-in rate limit. The state holds session cookies: it lives in
 * tests/e2e/.auth/, which is git-ignored.
 */
async function login(browser: Browser, email: string, opts: { colorScheme?: "light" | "dark" } = {}): Promise<Who> {
  const colorScheme = opts.colorScheme ?? "light";
  const dir = path.resolve("tests/e2e/.auth");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${email}.json`);

  if (existsSync(file)) {
    const context = await browser.newContext({ colorScheme, storageState: file });
    const page = await context.newPage();
    await page.goto("/inbox");
    if (/\/inbox$/.test(page.url())) return { context, page };
    await context.close(); // session expired or revoked: sign in again below
  }

  const context = await browser.newContext({ colorScheme });
  const page = await context.newPage();
  // Better Auth allows 3 sign-in requests per 10 s per client; space the users out.
  await page.waitForTimeout(11_000);
  await signIn(page, email);
  await context.storageState({ path: file });
  return { context, page };
}

test("workshop pricing change: draft to agreed v2 with acknowledgements", async ({ browser }) => {
  test.setTimeout(10 * 60_000);
  // Unique per run so reruns never collide with earlier requirements.
  const run = Date.now().toString(36);
  const title = `Workshop pricing ${run}`;
  const adoId = 100_000 + (Date.now() % 800_000);
  const adoUrl = `https://dev.azure.com/contoso/Events/_workitems/edit/${adoId}`;
  const sessions: Record<string, Who> = {};

  try {
    sessions.product = await login(browser, EMAIL.product);
    sessions.ux = await login(browser, EMAIL.ux);
    sessions.backend = await login(browser, EMAIL.backend);
    sessions.qa = await login(browser, EMAIL.qa);
    const priya = sessions.product.page;
    const uma = sessions.ux.page;
    const bo = sessions.backend.page;
    const quinn = sessions.qa.page;

    // 1. Product creates the requirement (creates a draft baseline).
    await priya.goto("/projects/EVT");
    await priya.getByRole("link", { name: "New requirement" }).click();
    await priya.waitForURL(/\/projects\/EVT\/requirements\/new$/);
    await priya.getByLabel("Feature", { exact: true }).selectOption({ label: "Workshops" });
    await priya.getByLabel("Title", { exact: true }).fill(title);
    await priya
      .getByLabel("Business rule", { exact: true })
      .fill("Workshop prices must be checked against the venue price list before a booking is confirmed.");
    await priya
      .getByLabel("Acceptance criteria", { exact: true })
      .fill("Prices below the venue minimum are rejected with a clear message\nThe booking summary shows the validated price");
    await priya.getByRole("button", { name: "Create draft" }).click();
    await priya.waitForURL(/\/requirements\/REQ-\d+$/, { timeout: 60_000 });
    const reqPath = new URL(priya.url()).pathname;
    const reqNumber = Number(/REQ-(\d+)/.exec(reqPath)![1]);

    // 2. UX adds a Figma reference to the baseline draft (the change page).
    await uma.goto(reqPath);
    const baselineHref = await uma.locator('a[href^="/changes/"]').first().getAttribute("href");
    expect(baselineHref).toMatch(/^\/changes\/\d+$/);
    await uma.goto(baselineHref!);
    await uma.getByRole("button", { name: "Add design link" }).click();
    await uma.getByLabel("Label", { exact: true }).fill("Pricing form");
    await uma.getByLabel("Design link", { exact: true }).fill(FIGMA_URL);
    await uma.getByLabel("Agreed version or name", { exact: true }).fill("v1");
    await uma.getByRole("button", { name: /^Save \(revision/ }).click();
    await expectSavedRevision(uma, 2);

    // 3. Backend links the Azure DevOps work item on the requirement page.
    await bo.goto(reqPath);
    await bo.getByText("Link a work item").click();
    await bo.getByLabel("Work item URL", { exact: true }).fill(adoUrl);
    await bo.getByLabel("Title (optional)", { exact: true }).fill("Validate workshop prices");
    await bo.getByRole("button", { name: "Link", exact: true }).click();
    await expectStatus(bo, "Work item linked.");

    // 4. Product agrees the baseline (window.confirm must be accepted).
    await priya.goto(baselineHref!);
    priya.once("dialog", (d) => d.accept());
    await priya.getByRole("button", { name: "Agree baseline" }).click();
    // The decision form unmounts once decided, so its success message is not shown (app bug, see report).
    await expect(priya.getByText("Accepted", { exact: true }).first()).toBeVisible();

    // 5. Backend marks development started.
    await bo.goto(reqPath);
    await bo.getByRole("button", { name: "Mark development started" }).click();
    // The start button unmounts with its message once development has started (app bug, see report).
    await expect(bo.getByText("Development started; changes now need impact review and acknowledgement.")).toBeVisible();

    // 6. Product proposes a requirement change, edits the rule, saves and submits it.
    await priya.goto(reqPath);
    await priya.getByRole("button", { name: "Requirement change", exact: true }).click();
    await priya.waitForURL(/\/changes\/\d+\?edit=1$/, { timeout: 60_000 });
    const changePath = new URL(priya.url()).pathname;
    await priya
      .getByLabel("Business rule", { exact: true })
      .fill("Workshop prices must be validated against the venue price list, and the validation result is stored with the booking.");
    await priya
      .getByLabel("Why is this change needed?", { exact: true })
      .fill("Venues send seasonal price lists; bookings need the stored validation result for audits.");
    await priya.getByLabel("backend", { exact: true }).check();
    await priya.getByLabel("qa", { exact: true }).check();
    await priya.getByRole("button", { name: /^Save \(revision/ }).click();
    await expectSavedRevision(priya, 2);
    await priya.getByRole("button", { name: "Submit for review" }).click();
    // The submit button unmounts with its message once submitted (app bug, see report).
    await expect(priya.getByText("Pending review", { exact: true }).first()).toBeVisible();

    // 7. Backend records impact.
    await bo.goto(changePath);
    await bo.getByLabel(/Extra effort/).fill("6");
    await bo.getByLabel(/^Impact \(UI/).fill("Price check endpoint and booking summary change; new validation result column.");
    await bo.getByRole("button", { name: "Save impact" }).click();
    await expectStatus(bo, "Impact recorded.");

    // 8. QA adds an acceptance criterion (saving bumps the revision), then records QA impact.
    await quinn.goto(changePath);
    await quinn.getByText(/Any project member can refine this proposal/).click();
    await quinn.getByRole("button", { name: "Add criterion" }).click();
    await quinn.getByLabel("Criterion 3", { exact: true }).fill("Capacity checks use the room size stored on the workshop");
    await quinn.getByRole("button", { name: /^Save \(revision/ }).click();
    await expectSavedRevision(quinn, 3);
    await quinn.getByLabel(/Extra effort/).fill("4");
    await quinn.getByLabel(/^Impact \(UI/).fill("Regression cases for capacity edges; contract tests for the new criterion.");
    await quinn.getByRole("button", { name: "Save impact" }).click();
    await expectStatus(quinn, "Impact recorded.");

    // 9. Product reloads (the revision moved) and accepts.
    await priya.goto(changePath);
    await shot(priya, "change-comparison-light");
    priya.once("dialog", (d) => d.accept());
    await priya.getByRole("button", { name: "Accept change" }).click();
    await expect(priya.getByText("Accepted", { exact: true }).first()).toBeVisible();

    // 10. The requirement shows v2, and history lists v1 and v2.
    await priya.goto(reqPath);
    await expect(priya.getByText("Agreed version 2")).toBeVisible();
    await shot(priya, "requirement-agreed-light");
    await priya.goto(`${reqPath}?tab=history`);
    await expect(priya.locator("li > span").getByText("v1", { exact: true })).toBeVisible();
    await expect(priya.locator("li > span").getByText("v2", { exact: true })).toBeVisible();
    // Comparing from "(empty)" shows the whole version, not just the last change.
    await priya.locator('select[name="from"]').selectOption("");
    await priya.getByRole("button", { name: "Compare", exact: true }).click();
    await priya.waitForURL(/from=&to=2/);
    await expect(priya.getByText("Nothing → v2", { exact: true })).toBeVisible();
    await expect(priya.locator('select[name="from"]')).toHaveValue("");

    // 11. Backend and QA find the change in their inbox and acknowledge it.
    for (const [name, who] of [
      ["backend", bo],
      ["qa", quinn],
    ] as const) {
      await who.goto("/inbox");
      const row = who
        .getByRole("listitem")
        .filter({ hasText: `REQ-${reqNumber} v2:` })
        .filter({ has: who.getByRole("button", { name: "Acknowledge", exact: true }) });
      await expect(row).toHaveCount(1);
      // What changed is readable here, and the change is not repeated as a notification.
      await expect(row.getByText("Capacity checks use the room size stored on the workshop")).toBeVisible();
      await expect(who.getByRole("link", { name: `Please acknowledge REQ-${reqNumber} v2` })).toHaveCount(0);
      if (name === "backend") await shot(who, "inbox-backend-light");
      await row.getByRole("button", { name: "Acknowledge", exact: true }).click();
      await expect
        .poll(async () => {
          await who.reload();
          return who
            .getByRole("listitem")
            .filter({ hasText: `REQ-${reqNumber} v2:` })
            .filter({ has: who.getByRole("button", { name: "Acknowledge", exact: true }) })
            .count();
        }, { timeout: 60_000 })
        .toBe(0);
    }

    // 12. The change page shows both acknowledgements.
    await priya.goto(changePath);
    await expect(priya.getByText("Acknowledgements (2/2)")).toBeVisible();

    // Dark mode screenshot of the agreed requirement, as Product.
    const dark = await login(browser, EMAIL.product, { colorScheme: "dark" });
    sessions.dark = dark;
    await dark.page.goto(reqPath);
    await expect(dark.page.getByText("Agreed version 2")).toBeVisible();
    await shot(dark.page, "requirement-agreed-dark");
  } finally {
    for (const who of Object.values(sessions)) await who.context.close();
  }
});
