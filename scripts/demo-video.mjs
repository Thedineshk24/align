// Records a captioned full-HD walkthrough of Align against a running instance (sample data only).
// Every step is performed in the real app; each person has their own signed-in browser session.
// Needs ffmpeg, a freshly seeded `qa` database, SEED_PASSWORD (from .env.local; never printed) and a working AI provider.
// Usage: node scripts/demo-video.mjs [baseURL] [out.mp4] [speed]     DRY_RUN=1 checks the steps without pauses.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

try {
  process.loadEnvFile(".env.local");
} catch {}
if (process.env.NEON_BRANCH !== "qa") throw new Error("Refusing to record: this is not the qa branch.");
const [base = "http://localhost:3001", out = "recordings/align-walkthrough.mp4", speed = "1.25"] = process.argv.slice(2);
const DRY = Boolean(process.env.DRY_RUN);
const PEOPLE = {
  priya: ["Priya", "Product"],
  uma: ["Uma", "UX"],
  bo: ["Bo", "Backend"],
  quinn: ["Quinn", "QA"],
  admin: ["Admin", "Administrator"],
};

// 1920x1080 video: the app on top, a caption strip below so captions never cover the app.
const FRAME = { width: 1920, height: 990 };
const STRIP = 1080 - FRAME.height;

const work = mkdtempSync(path.join(tmpdir(), "align-demo-"));
const frames = []; // { file, at }
const captions = [];
let n = 0;
const keep = (list, data, ext) => {
  const file = path.join(work, `${String(++n).padStart(6, "0")}.${ext}`);
  writeFileSync(file, data);
  list.push({ file, at: Date.now() });
};

const ffmpeg = (...args) => {
  const r = spawnSync("ffmpeg", ["-y", "-v", "error", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(0, 600)}`);
};
/** Size and colour layout of a JPEG. ffmpeg drops footage when these change mid-stream. */
function jpegFormat(file) {
  const b = readFileSync(file);
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    const marker = b[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      const sampling = Array.from({ length: b[i + 9] }, (_, c) => b[i + 11 + c * 3].toString(16));
      return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)} ${sampling.join("-")}`;
    }
  }
  return "unknown";
}

const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, DRY ? Math.min(ms, 30) : ms)));

// --- captions and cards -----------------------------------------------------
const studio = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const FONT = "font-family:system-ui,-apple-system,sans-serif";
let who = "";
let recording = null;
let readUntil = 0;
/** Lets the current caption stay long enough to read, then shows the next one. */
async function say(text) {
  await sleep(readUntil - Date.now());
  console.log(`${who || "-"}: ${text}`);
  const chip = who ? `<b style="background:#fff;color:#111;border-radius:8px;padding:6px 14px;font-size:22px;font-weight:600;white-space:nowrap">${esc(who)}</b>` : "";
  await studio.setContent(`<body style="margin:0;background:#111;color:#fff;${FONT}"><div style="height:${STRIP}px;display:flex;align-items:center;gap:22px;padding:0 32px;font-size:26px;line-height:1.25">${chip}<span>${esc(text)}</span></div>`);
  keep(captions, await studio.screenshot({ clip: { x: 0, y: 0, width: 1920, height: STRIP } }), "png");
  readUntil = Date.now() + 900 + text.length * 55;
}
async function card(title, sub, ms) {
  await sleep(readUntil - Date.now());
  await studio.setContent(`<body style="margin:0;background:#fafafa;color:#111;${FONT}"><div style="height:${FRAME.height}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;text-align:center"><div style="font-size:72px;font-weight:700;letter-spacing:-.02em">${esc(title)}</div><div style="font-size:32px;line-height:1.4;color:#555;max-width:1250px">${esc(sub)}</div></div>`);
  const picture = await studio.screenshot({ type: "jpeg", quality: 95, clip: { x: 0, y: 0, ...FRAME } });
  await studio.setContent(`<body style="margin:0;background:#111">`);
  const blank = await studio.screenshot({ clip: { x: 0, y: 0, width: 1920, height: STRIP } });
  // The camera stops here, so a late frame from the last scene cannot cover the card.
  if (recording) await recording.screencast.stop();
  recording = null;
  keep(frames, picture, "jpg");
  keep(captions, blank, "png");
  readUntil = 0;
  await sleep(ms);
}

// --- browser sessions -------------------------------------------------------
/** A pointer that glides to each target, since recorded pages have no visible mouse. */
const pointer = () => {
  // Everything in Align is sized in rem: a larger root size keeps text readable in a small player.
  const larger = new CSSStyleSheet();
  larger.replaceSync("html{font-size:20px}");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, larger];
  const make = () => {
    const el = document.createElement("div");
    const [x, y] = JSON.parse(sessionStorage.getItem("demo-pointer") ?? "[950,520]");
    el.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.6.9L16 21.5l-2.9 1.3-3.4-7L4 20z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    el.style.cssText = `position:fixed;left:-4px;top:-2px;z-index:2147483647;pointer-events:none;transition:transform .4s cubic-bezier(.3,.7,.2,1);transform:translate(${x}px,${y}px)`;
    document.documentElement.appendChild(el);
    addEventListener("mousemove", (e) => {
      el.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
      sessionStorage.setItem("demo-pointer", JSON.stringify([e.clientX, e.clientY]));
    }, true);
    addEventListener("mousedown", (e) => {
      const ring = document.createElement("div");
      ring.style.cssText = `position:fixed;left:${e.clientX - 16}px;top:${e.clientY - 16}px;width:32px;height:32px;border-radius:50%;background:rgba(245,158,11,.45);z-index:2147483646;pointer-events:none`;
      document.documentElement.appendChild(ring);
      ring.animate([{ transform: "scale(.4)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 450 }).onfinish = () => ring.remove();
    }, true);
  };
  if (document.readyState === "complete") make();
  else addEventListener("load", make);
};

const pages = {};
let page;
async function open(role) {
  const context = await browser.newContext({ viewport: FRAME, colorScheme: "light" });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(pointer);
  pages[role] = await context.newPage();
  pages[role].on("pageerror", (e) => console.error("page error:", e.message));
}
async function submitSignIn(p, role) {
  for (let attempt = 1; ; attempt++) {
    await p.getByRole("button", { name: "Sign in with password" }).click();
    if (await p.waitForURL(/\/inbox/, { timeout: 8000 }).then(() => true, () => false)) return;
    if (attempt >= 6) throw new Error(`Sign-in failed for ${role}`);
    await new Promise((r) => setTimeout(r, 11_000)); // three sign-ins per 10 s are allowed
  }
}
/** Moves the camera to another person's session. */
async function camera(role) {
  if (recording) await recording.screencast.stop();
  page = pages[role];
  recording = page;
  who = `${PEOPLE[role][0]} · ${PEOPLE[role][1]}`;
  await page.bringToFront();
  await page.screencast.start({ size: FRAME, quality: 95, onFrame: ({ data }) => keep(frames, data, "jpg") });
  keep(frames, await page.screenshot({ type: "jpeg", quality: 95 }), "jpg");
}
async function as(role, reason) {
  await card(PEOPLE[role].join(" · "), reason, 1900);
  await camera(role);
}

// --- actions ----------------------------------------------------------------
const pause = (ms = 1200) => sleep(ms);
/** Keeps the picture and its caption together: finish reading before leaving the page. */
const read = () => sleep(readUntil - Date.now());
const go = async (url) => {
  await read();
  await page.goto(base + url, { waitUntil: "load" });
  await page.locator("h1").first().waitFor();
  await pause(500);
};
async function show(target, block = "center") {
  await target.first().waitFor();
  // Scroll the content area only, as a person would; scrollIntoView can also shift the page around it.
  await target.first().evaluate((el, b) => {
    const main = el.closest("main") ?? document.scrollingElement;
    const box = el.getBoundingClientRect();
    const view = main.getBoundingClientRect();
    const room = b === "center" ? (main.clientHeight - Math.min(box.height, main.clientHeight - 80)) / 2 : 80;
    main.scrollBy({ top: box.top - view.top - room, behavior: "smooth" });
  }, block);
  await pause(900);
}
async function click(target) {
  await target.waitFor();
  const inView = await target.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 20; });
  if (!inView) await show(target);
  await target.hover();
  await pause(480);
  await target.click();
}
async function type(target, text) {
  await click(target);
  await target.press("ControlOrMeta+a");
  await target.pressSequentially(text, { delay: DRY ? 0 : 14 });
  await pause(300);
}
async function paste(target, text) {
  await click(target);
  await target.fill(text);
  await pause(450);
}
// Next.js keeps the previous page in the DOM, hidden: only ever use what is on screen.
const seen = (target) => target.filter({ visible: true });
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
const field = (name) => seen(page.getByLabel(name, { exact: typeof name === "string" }));
const text = (value) => seen(page.getByText(value)).first();
const confirmNext = () => page.once("dialog", (d) => d.accept());

const TITLE = "Workshop refunds";
const RULE = "Attendees get a full refund when they cancel at least 7 days before the workshop.";
const NEW_RULE = "Attendees get a full refund when they cancel at least 14 days before the workshop, and the refund reason is stored with the booking.";
const CRITERIA = "The refund amount is shown before cancelling\nLate cancellations are refused with a clear message";

let failed = null;
try {
  for (const role of Object.keys(PEOPLE)) await open(role);
  for (const role of ["uma", "bo", "quinn", "admin"]) {
    const p = pages[role];
    await p.goto(`${base}/login`);
    await p.getByLabel("Email", { exact: true }).fill(`${role}@align.test`);
    await p.getByLabel("Password", { exact: true }).fill(process.env.SEED_PASSWORD);
    await submitSignIn(p, role);
  }
  await new Promise((r) => setTimeout(r, 11_000)); // so the sign-in on camera is never rate limited

  await card("Align", "Requirements and designs keep changing after work has started. Align keeps one agreed version, shows exactly what changed, and makes sure everyone affected has read it.", 7500);

  // 1. Product signs in and writes a requirement
  await pages.priya.goto(`${base}/inbox`);
  await pages.priya.waitForURL(/\/login/);
  await camera("priya");
  await say("Align is private: every page asks you to sign in, and an administrator creates the accounts.");
  await type(field("Email"), "priya@align.test");
  await paste(field("Password"), process.env.SEED_PASSWORD);
  await read();
  await submitSignIn(page, "priya");
  await page.getByRole("heading", { name: /^Notifications/ }).waitFor();
  await say("The inbox lists everything waiting for you. Priya is up to date.");
  await pause(2200);
  await read();
  await click(page.getByRole("link", { name: "Projects", exact: true }));
  await page.waitForURL(/\/projects$/);
  await pause(600);
  await click(page.locator("main").getByRole("link", { name: /Events/ }).first());
  await page.waitForURL(/\/projects\/EVT$/);
  await say("A project shows its features, requirements, pending changes, open questions and team.");
  await pause(3000);
  await read();
  await click(page.getByRole("link", { name: "New requirement" }).first());
  await page.waitForURL(/\/requirements\/new$/);
  await say("Priya writes a new requirement: a title, the business rule and the acceptance criteria.");
  await field("Feature").selectOption({ label: "Workshops" });
  await type(field("Title"), TITLE);
  await type(field("Business rule"), RULE);
  await type(field("Acceptance criteria"), CRITERIA);
  await read();
  await click(button("Create draft"));
  await page.waitForURL(/\/requirements\/REQ-\d+$/);
  const reqPath = new URL(page.url()).pathname;
  const REQ = reqPath.split("/").pop();
  await text("Draft").waitFor();
  const baseline = await seen(page.locator('main a[href^="/changes/"]')).first().getAttribute("href");
  await say("It starts as a draft. The team agrees the first version together.");
  await pause(2500);

  await say("Before anyone agrees to it, Priya asks the AI reviewer to look for gaps.");
  await show(page.getByRole("heading", { name: "AI requirement review" }), "start");
  await read();
  await click(button("Run review"));
  await text(/Last run|The AI reviewer failed/).waitFor({ timeout: 60_000 });
  if (await text("The AI reviewer failed").isVisible()) throw new Error("The AI provider did not answer; record again.");
  await show(page.getByRole("heading", { name: "AI requirement review" }), "start");
  await say("It asks about what the text leaves open. It never changes the requirement: people decide.");
  await pause(5200);
  await read();
  await click(button("Add to discussion").first());
  await say("One click turns a useful finding into a question for the team.");
  await pause(2400);

  // 2. UX attaches the design
  await pages.uma.goto(base + baseline);
  await as("uma", "adds the design");
  await say("Uma attaches the design. Any secure link works: Figma, Claude, ChatGPT or a prototype.");
  await click(button("Add design link"));
  await type(field("Label"), "Refund form");
  await paste(field("Design link"), "https://www.figma.com/design/AbC123/Refund-form");
  await type(field("Agreed version or name"), "v1");
  await say("The link is saved with the version of the design being agreed.");
  await click(button(/^Save \(revision/));
  await button("Save (revision 2 → 3)").waitFor();
  await pause(1500);

  // 3. Backend links the work item
  await pages.bo.goto(base + reqPath);
  await as("bo", "links the development work");
  await say("Bo links the Azure DevOps work item, so the requirement and the work stay connected.");
  await click(text("Link a work item"));
  await paste(field("Work item URL"), "https://dev.azure.com/contoso/Events/_workitems/edit/2041");
  await type(field("Title (optional)"), "Cancel and refund a workshop");
  await click(button("Link"));
  await text("Cancel and refund a workshop").waitFor();
  await pause(1800);

  // 4. Product agrees version 1
  await pages.priya.goto(base + baseline);
  await as("priya", "agrees the first version");
  await say("Priya reviews the rule, the criteria and the design, then agrees them as version 1.");
  await show(page.getByRole("heading", { name: "Design references" }));
  await pause(1800);
  confirmNext();
  await read();
  await click(button("Agree baseline"));
  await text(/Accepted by/).waitFor();
  await go(reqPath);
  await say("Version 1 is agreed and can never be edited. Any later change must be proposed.");
  await show(page.getByRole("heading", { name: "Design references" }));
  await pause(1800);

  // 5. Backend acknowledges and starts
  await pages.bo.goto(`${base}/inbox`);
  await as("bo", "reads version 1 and starts development");
  const ackRow = (v) => page.getByRole("listitem").filter({ hasText: `${REQ} v${v}:` }).filter({ has: button("Acknowledge") });
  await show(ackRow(1));
  await say("The agreed text is readable right in the inbox. Bo acknowledges version 1.");
  await pause(2200);
  await read();
  await click(ackRow(1).getByRole("button", { name: "Acknowledge" }));
  await ackRow(1).waitFor({ state: "detached" });
  await pause(900);
  await go(reqPath);
  await click(button("Mark development started"));
  await text(/Development started/).waitFor();
  await say("Development has started. From now on, a standard change needs an impact review first.");
  await pause(2200);

  // 6. Product proposes a late change
  await pages.priya.goto(base + reqPath);
  await as("priya", "needs to change the rule after development started");
  await say("Finance asks for a longer notice period. Priya proposes a change instead of editing quietly.");
  await read();
  await click(button("Requirement change"));
  await page.waitForURL(/\/changes\/\d+\?edit=1$/);
  const change = new URL(page.url()).pathname;
  const CR = `CR-${change.split("/").pop()}`;
  await type(field("Why is this change needed?"), "Rooms are paid for 14 days ahead, and finance audits every refund.");
  await type(field("Business rule"), NEW_RULE);
  await say("The design changed too: the Figma mock-up is replaced by a clickable Claude prototype.");
  await paste(field("Design link"), "https://claude.ai/public/artifacts/refund-form");
  await type(field("Agreed version or name"), "draft 2");
  await say("Priya names the teams this affects.");
  await click(field("backend"));
  await click(field("qa"));
  await click(button(/^Save \(revision/));
  await button("Save (revision 2 → 3)").waitFor();
  await click(button("Submit for review"));
  await text("Pending review").waitFor();
  await go(change);
  await show(page.getByRole("heading", { name: "Business rule" }));
  await say("The comparison shows whole old and new phrases, side by side in the sentence.");
  await pause(4200);
  await show(page.getByRole("heading", { name: "Design references" }));
  await say("The design shows its new version, and a link back to the previous one.");
  await pause(3200);

  // 7. Backend reviews the impact
  await pages.bo.goto(`${base}/inbox`);
  await as("bo", "reviews the impact on backend work");
  const impactRow = () => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(`${CR} ·`) }) });
  await show(impactRow());
  await say("The change arrives in Bo's inbox, listed once, with what changed shown underneath.");
  await pause(3800);
  await read();
  await click(impactRow().getByRole("link", { name: new RegExp(`${CR} ·`) }));
  await page.waitForURL(/\/changes\/\d+/);
  await say("Bo records what the change costs the backend team: 6 hours.");
  await type(field(/Extra effort/), "6");
  await type(field(/^Impact \(UI/), "Refund check uses 14 days; new column for the refund reason.");
  await click(button("Save impact"));
  await text("Impact recorded.").waitFor();
  await pause(1500);

  // 8. QA improves the proposal and asks a question
  await pages.quinn.goto(base + change);
  await as("quinn", "finds a gap in the proposal");
  await say("Anyone on the project can improve a proposal. Quinn adds a missing criterion.");
  await click(text(/Any project member can refine this proposal/));
  await click(button("Add criterion"));
  await type(field("Criterion 3"), "A refund cannot be saved without a reason");
  await click(button(/^Save \(revision/));
  await button("Save (revision 3 → 4)").waitFor();
  await say("Quinn adds the QA impact: 4 hours of extra testing.");
  await type(field(/Extra effort/), "4");
  await type(field(/^Impact \(UI/), "New tests around the 14-day limit and the refund reason.");
  await click(button("Save impact"));
  await text("Impact recorded.").waitFor();
  await pause(1000);
  const question = () => seen(page.getByRole("listitem").filter({ hasText: "keep the 7-day rule?" }).filter({ has: page.getByRole("button", { name: "Reply" }) }));
  await go(`${reqPath}?tab=discussion`);
  await say("Quinn also asks a question and assigns it to Priya, so it cannot get lost in a chat.");
  await type(field("Ask a question or raise a concern"), "Do people who already booked keep the 7-day rule?");
  const assignee = field("Assign to (optional)");
  await assignee.selectOption(await assignee.locator("option", { hasText: "Priya" }).getAttribute("value"));
  await click(button("Post question"));
  await question().getByRole("button", { name: "Reply" }).waitFor();
  await pause(1800);

  // 9. Product decides
  await pages.priya.goto(`${base}/inbox`);
  await as("priya", "decides with the full picture");
  await say("Priya sees the change waiting for a decision, with the impact updates from both teams.");
  await pause(3600);
  await show(page.getByRole("heading", { name: /^Questions assigned to you/ }));
  await say("Quinn's question is waiting here too.");
  await pause(1500);
  await go(`${reqPath}?tab=discussion`);
  await type(question().getByLabel("Reply", { exact: true }), "Yes. The new rule applies to bookings made from 1 February.");
  await click(question().getByRole("button", { name: "Reply" }));
  await text("The new rule applies to bookings").waitFor();
  await say("The answer is recorded as a decision, so nobody has to ask again.");
  await read();
  await click(question().getByRole("link", { name: "Record as decision" }));
  await page.waitForURL(/\/decisions/);
  await type(field("Decision"), "Existing bookings keep the 7-day refund rule.");
  await type(field("Reason"), "People booked under those terms. New bookings from 1 February use 14 days.");
  await click(button("Record decision"));
  await text("Existing bookings keep the 7-day refund rule.").waitFor();
  await pause(1500);
  await go(change);
  await show(page.getByRole("heading", { name: /impact assessment/i }));
  await say("Both teams have answered: 10 hours of extra work in total. Priya accepts the change.");
  await pause(2600);
  confirmNext();
  await read();
  await click(button("Accept change"));
  await text(/Accepted by/).waitFor();
  await go(`${reqPath}?tab=history&from=1&to=2`);
  await say("Version 2 is now the agreed version. Version 1 is kept, with who agreed it and why.");
  await pause(2800);
  await show(page.getByRole("heading", { name: "Acceptance criteria" }));
  await say("Any two versions can be compared at any time.");
  await pause(2600);

  // 10. Everyone affected acknowledges
  for (const [role, reason] of [["bo", "reads the accepted change"], ["quinn", "reads it too"]]) {
    await pages[role].goto(`${base}/inbox`);
    await as(role, reason);
    await show(ackRow(2));
    await say(role === "bo" ? "Bo sees exactly what was agreed and acknowledges version 2." : "Quinn acknowledges as well, so everyone affected has now read the change.");
    await pause(role === "bo" ? 3400 : 2200);
    await read();
    await click(ackRow(2).getByRole("button", { name: "Acknowledge" }));
    await ackRow(2).waitFor({ state: "detached" });
    await pause(1200);
  }
  await go("/metrics");
  await say("Rework caused by late changes can be recorded, so the team sees what they really cost.");
  await field("Requirement (optional)").fill(REQ);
  await field("Team").selectOption("qa");
  await type(field("Actual hours"), "3");
  await type(field("What was redone"), "Rewrote the refund tests for the 14-day rule.");
  await type(field("Cause"), "The rule changed after the tests were written.");
  await click(button("Record"));
  await text("Rewrote the refund tests").waitFor();
  await show(page.locator("h1"), "start");
  await say("Every number here comes from what the team recorded in Align.");
  await pause(2500);

  // 11. Administrator
  await pages.admin.goto(base + change);
  await as("admin", "has the whole record");
  await say("One page tells the whole story: what changed, why, the impact, the decision and who has read it.");
  await text("Acknowledgements (2/2)").waitFor();
  await pause(3600);
  await go("/settings/members");
  await say("Administrators create accounts and choose each person's role.");
  await pause(2200);
  await go("/settings/integrations");
  await say("Integrations show what is on and off. The AI review sends text to Gemini only when someone asks.");
  await pause(3200);
  await card("Align", "One agreed version. Every change visible. Everyone affected has read it.", 5500);
} catch (e) {
  failed = e;
  console.error("Walkthrough stopped:", e.message.split("\n").slice(0, 6).join("\n"));
  await page?.screenshot({ path: path.join(path.dirname(out), "walkthrough-stopped.png") }).catch(() => {});
} finally {
  if (recording) await recording.screencast.stop().catch(() => {});
  await browser.close();
}

if (!failed) {
  try {
    const end = Date.now();
    const start = Math.min(frames[0].at, captions[0].at);
    // Bring every frame to one format, then make sure of it.
    const count = new Map();
    for (const f of frames) count.set((f.format = jpegFormat(f.file)), (count.get(f.format) ?? 0) + 1);
    const usual = [...count].sort((x, y) => y[1] - x[1])[0][0];
    for (const f of frames.filter((x) => x.format !== usual)) {
      const fixed = `${f.file}.fixed.jpg`;
      ffmpeg("-i", f.file, "-vf", `scale=${FRAME.width}:${FRAME.height}`, "-pix_fmt", "yuvj420p", "-q:v", "1", fixed);
      f.file = fixed;
      if (jpegFormat(fixed) !== usual) throw new Error(`Frame format ${jpegFormat(fixed)} differs from ${usual}`);
    }
    // Each picture stays until the next one arrives.
    const list = (items, name) => {
      const file = path.join(work, name);
      const lines = ["ffconcat version 1.0"];
      items.forEach((f, i) => lines.push(`file '${f.file}'`, `duration ${((Math.max(items[i + 1]?.at ?? end, f.at) - (i ? f.at : start)) / 1000).toFixed(3)}`));
      lines.push(`file '${items.at(-1).file}'`);
      writeFileSync(file, lines.join("\n"));
      return file;
    };
    mkdirSync(path.dirname(out), { recursive: true });
    const input = (f) => ["-f", "concat", "-safe", "0", "-i", f];
    const even = `setpts=PTS/${Number(speed)},fps=30`;
    const seconds = (end - start) / 1000 / Number(speed);
    console.log(`Encoding ${frames.length} frames, ${seconds.toFixed(1)} s at ${speed}x`);
    ffmpeg(
      ...input(list(frames, "frames.txt")), ...input(list(captions, "captions.txt")),
      "-filter_complex", `[0:v]scale=${FRAME.width}:${FRAME.height},${even}[a];[1:v]scale=1920:${STRIP},${even}[c];[a][c]vstack,format=yuv420p[v]`,
      "-map", "[v]", "-t", seconds.toFixed(2), "-c:v", "libx264", "-crf", "20", "-preset", "medium", "-movflags", "+faststart", out,
    );
    const saved = Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], { encoding: "utf8" }).stdout);
    if (Math.abs(saved - seconds) > 1) throw new Error(`The video is ${saved} s long but should be ${seconds.toFixed(1)} s`);
    console.log(`Saved ${out} (${saved.toFixed(1)} s)`);
  } catch (e) {
    failed = e;
    console.error(e.message);
  }
}
if (failed) {
  console.error("Frames kept in", work);
  process.exitCode = 1;
} else rmSync(work, { recursive: true, force: true });
