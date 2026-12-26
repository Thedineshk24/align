import { expect, test, type Page } from "@playwright/test";
import { EMAIL, seedPassword, signIn } from "./helpers";

const main = (page: Page) => page.locator("#main");
const open = async (page: Page, path: string) => {
  await page.goto(path);
  await page.locator('[aria-busy="true"]').first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
};
const stamp = Date.now().toString(36);

test("a link to a tab still opens that tab after signing in", async ({ page }) => {
  await page.goto("/requirements/REQ-1?tab=discussion");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL.product);
  await page.getByLabel("Password", { exact: true }).fill(seedPassword());
  await page.getByRole("button", { name: "Sign in with password" }).click();
  await page.waitForURL(/\/requirements\/REQ-1\?tab=discussion$/, { timeout: 60_000 });
});

test("addresses that cannot exist say Not found", async ({ page }) => {
  await signIn(page, EMAIL.product);
  for (const path of ["/requirements/REQ-99999999999999999999", "/changes/99999999999", "/requirements/%2545", "/nope", "/projects/EVT/features/nope"]) {
    await open(page, path);
    await expect(page.getByRole("heading", { name: "Not found" }), path).toBeVisible();
  }
  // A broken escape used to be a bare "Internal Server Error".
  for (const path of ["/requirements/%E0%A4%A", "/projects/%E0%A4%A"]) {
    const broken = await page.request.get(path);
    expect(broken.status(), path).toBe(404);
    expect(await broken.text()).toContain("There is no page at this address.");
  }
});

test("keyboard focus stays on the button after sending a form", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL.product);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-0000");
  const signInButton = page.getByRole("button", { name: "Sign in with password" });
  await signInButton.click();
  await expect(page.getByRole("alert").filter({ hasText: /incorrect|Too many/ })).toBeVisible();
  await expect(signInButton).toBeFocused();

  await signIn(page, EMAIL.product);
  await open(page, "/requirements/REQ-1?tab=discussion");
  const text = `Sent once ${stamp}?`;
  await page.getByLabel("Ask a question or raise a concern").fill(text);
  const post = page.getByRole("button", { name: "Post question" });
  await post.focus();
  // Impatient: three presses must still send it once.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
  await expect(main(page).locator("li").getByText(text)).toBeVisible();
  await expect(post).toBeFocused();
  await page.reload();
  await expect(main(page).locator("li").getByText(text)).toHaveCount(1);
});

test("someone without a role is told why they cannot get in; removing access asks first", async ({ page, browser }) => {
  const email = `norole-${stamp}@align.test`;
  await signIn(page, EMAIL.admin);
  await open(page, "/settings/members");
  await page.getByLabel("Name", { exact: true }).fill(`Nora ${stamp}`);
  await page.getByLabel("Work email", { exact: true }).fill(email);
  await page.getByLabel(/^Initial password/).fill(seedPassword());
  await page.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByRole("status").filter({ hasText: "User created" })).toBeVisible();

  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto("/login");
  await theirs.getByLabel("Email", { exact: true }).fill(email);
  await theirs.getByLabel("Password", { exact: true }).fill(seedPassword());
  await theirs.getByRole("button", { name: "Sign in with password" }).click();
  await expect(theirs.getByText("this account has no access yet")).toBeVisible();
  await theirs.context().close();

  // Unticking every role and removing a member both ask; "Cancel" changes nothing.
  const asked: string[] = [];
  page.on("dialog", (d) => (asked.push(d.message()), d.dismiss()));
  const row = page.getByRole("row", { name: /Quinn QA/ });
  await row.getByLabel("qa", { exact: true }).uncheck();
  await row.getByRole("button", { name: "Save roles" }).click();
  const member = main(page).locator("li").filter({ hasText: "Quinn QA" }).first();
  await member.getByRole("button", { name: "Remove" }).click();
  expect(asked).toEqual([expect.stringMatching(/every role from Quinn QA/), expect.stringMatching(/Remove Quinn QA from EVT/)]);
  await page.reload();
  await expect(page.getByRole("row", { name: /Quinn QA/ }).getByLabel("qa", { exact: true })).toBeChecked();
  await expect(member.getByRole("button", { name: "Remove" })).toBeVisible();

  await open(page, "/requirements/REQ-1");
  await main(page).getByRole("button", { name: /^Remove / }).first().click();
  await main(page).getByRole("button", { name: /^Unlink work item/ }).first().click();
  expect(asked.slice(2)).toEqual([expect.stringMatching(/told about changes/), expect.stringMatching(/Unlink work item/)]);
});

test("an administrator outside a project is told to join it before adding a requirement", async ({ page }) => {
  await signIn(page, EMAIL.admin);
  const key = `Z${stamp.slice(-6)}`.toUpperCase();
  await open(page, "/projects");
  await page.getByLabel("Key", { exact: true }).fill(key);
  await page.getByLabel("Name", { exact: true }).fill("Outside");
  await page.getByLabel("Project owner", { exact: true }).selectOption({ label: "Priya Product (product)" });
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Project ${key} created.` })).toBeVisible();
  await open(page, `/projects/${key}/requirements/new`);
  await expect(main(page).getByText("Add yourself to this project first")).toBeVisible();
  await main(page).getByRole("link", { name: "Members" }).click();
  await page.waitForURL(/\/settings\/members/);
});
