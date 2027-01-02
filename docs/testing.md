# Testing

## Layers

| Layer | Command | Files | Needs a database |
| --- | --- | --- | --- |
| Unit | `npm test` | `src/features/change-requests/diff.test.ts` (25 tests: phrase-level comparison, snapshot diff, changed parts), `src/features/notifications/group.test.ts` (3 tests: one entry per change), `src/lib/urls.test.ts` (6 tests: design, screenshot and ADO link rules), `src/features/change-requests/schemas.test.ts` (8 tests: design and screenshot links in a proposal), `src/proxy.test.ts` (9 tests: which page a visitor gets), `src/lib/public-mode.test.ts` (12 tests: settings and network addresses), `src/db/connection.test.ts` (5 tests: which database is used), `src/db/migrations.test.ts` (3 tests: Amplify's copies, and every table closed), and small ones beside `src/features/validate.ts`, `src/features/ai-review/config.ts` and `src/lib/{refs,format,action-error,retry}.ts` | No |
| Integration | `npm test` | `tests/integration/change-workflow.test.ts` (13 tests), `tests/integration/evidence.test.ts` (11 tests), `tests/integration/inbox.test.ts` (4 tests), `tests/integration/safeguards.test.ts` (7 tests), `tests/integration/auth.test.ts` (4 tests), `tests/integration/rules.test.ts` (16 tests), and seven files about organizations, the demo and sign-up (60 tests) | Yes: `qa-test` branch |
| End-to-end | `npm run test:e2e` | `tests/e2e/` (Playwright, Chromium) | Yes, via the app: `qa-test` or a database on this computer |

Typecheck and lint are separate: `npm run typecheck` and `npm run lint`.

## Integration tests and the database guard

- Integration tests run on the Neon branch **`qa-test`** only. Never `qa` or `production`.
- `tests/db-guard.ts` throws unless `process.env.NEON_BRANCH === "qa-test"`. `tests/global-setup.ts` calls it before applying migrations.
- Browser tests use `assertDisposableDatabase` in the same file: `qa-test`, or a database on this computer.
- `vitest.config.mts` loads `.env.test.local`. Existing environment variables are not overridden.
- Files run one at a time (`fileParallelism: false`) because they share one database.
- Timeouts are generous (10 minutes per test) because queries from a laptop to Neon us-east-2 are slow.

Create `.env.test.local` with the `qa-test` branch values:

```
NEON_BRANCH=qa-test
DATABASE_URL=<pooled URL for the qa-test endpoint>
DATABASE_URL_UNPOOLED=<direct URL for the qa-test endpoint>
```

Keep this file out of git (`.env*` is ignored).

If `DATABASE_URL` is not set, global setup prints a warning and skips migrations. What the integration tests do then is not verified; set the variables before relying on them.

Re-run migrations on `qa-test` whenever `drizzle/` changes. Global setup does this automatically on each run.

## What the integration tests cover

Change workflow (`change-workflow.test.ts`):
- Product creates a requirement with a draft baseline; other roles are refused
- Non-members cannot see a project
- Accepting the baseline creates version 1 and acknowledgement assignments
- Agreed versions cannot be updated or deleted (database trigger)
- Only one open proposal per requirement
- Edits against a stale revision are rejected
- Full post-development change: impact, accept, notify, acknowledge
- Acknowledgements are isolated per version
- Deferring leaves the baseline untouched
- Design change snapshots the Figma reference into the new version
- A design outside Figma is agreed with its version
- Invalid design and ADO links are rejected
- Two concurrent accepts of one proposal: exactly one wins

Evidence and admin (`evidence.test.ts`):
- Assigned questions notify the assignee and can be resolved
- Decisions link to requirements and close their source discussion
- AI review refuses to run without a provider (no fabricated output)
- A provider failure is recorded without changing the requirement
- Malformed AI output is rejected, not stored
- Findings are stored against the reviewed proposal; dismiss and convert both work
- Rework incidents validate actual hours
- User and membership management is admin-only

Inbox (`inbox.test.ts`):
- A change is listed once at every stage, with what it alters
- News about a listed change shows on its row
- The unread badge counts a change once; reading it never covers updates that arrived later
- Someone who left the project sees nothing about it
- A withdrawn proposal is labelled as withdrawn

Safeguards (`safeguards.test.ts`):
- A requirement marked done still needs impact reviews and acknowledgements for a change
- Someone removed from a project is not asked for anything there, and keeps their work elsewhere
- A new requirement has the same limits as later edits

Sign-in (`auth.test.ts`):
- People cannot rename themselves
- Password guesses are limited per account, whatever network address they claim

Smaller rules (`rules.test.ts`):
- Dependencies: no loops, also when two opposite ones arrive together
- A refused second proposal does not use up a CR number
- An impact review or AI finding is not handled again once someone else has decided it
- Rework: found by requirement number, the same answer for outsiders whether or not it exists, plain messages about hours
- Work items of two Azure DevOps organisations; text that imitates the AI prompt markers; the 24-hour acknowledgement rate

Organizations, demo and sign-up:
- `organizations.test.ts`: numbers count from 1 in each organization, also under load; the database refuses a mix of two organizations
- `migration.test.ts`: the update moves existing work into one organization and keeps every number (in a temporary schema)
- `separation.test.ts`: every service function refuses another organization's ids exactly like ids that do not exist. A new function fails this test until it is added
- `limits.test.ts`: limits hold when uses arrive together
- `abuse.test.ts`: what one stranger could use up for everyone else: storage, AI reviews, demos, sign-ups, and other people's addresses
- `demo.test.ts`: what each person finds in a new copy, switching only inside one demo, no web address for a session without a password
- `signup.test.ts`: all or nothing, one organization for a form sent twice, limits, off by default

AI review tests inject a fake `Reviewer`, so no provider is called. `src/features/ai-review/config.test.ts` (3 tests) covers which provider is used.

## End-to-end tests

`npm run test:e2e` starts `next dev` on port 3100 (`E2E_PORT` changes the port), with the demo and sign-up on, against the database in `.env.test.local` (then `.env.local`). It refuses any branch but `qa-test`, unless the database is on this computer. If a server already answers on that port, the tests use it: make sure it uses a test database too. They run:

- `auth.spec.ts`: unauthenticated redirect, wrong password, valid login, non-admin blocked from Settings → Members.
- `critical-flow.spec.ts`: Product creates a requirement → UX adds a design link → Backend links an ADO item → Product agrees the baseline → Backend starts development → Product proposes, saves and submits a change → Backend and QA record impact (QA also edits, which marks Backend's impact stale) → Product accepts → v2 is current and history lists v1 and v2 → Backend and QA acknowledge from the inbox → the change shows 2/2 acknowledgements. Screenshots go to `tests/e2e/screenshots/` (light and dark).

- `forms-and-phone.spec.ts`: a refused form keeps what was typed; every page fits screens 375 and 320 px wide, with long unbroken text; a done requirement can be reopened; the sign-in limit says how long to wait.
- `public.spec.ts`: the landing page, also without JavaScript; the same header and footer on sign-in and sign-up; the demo as all four people; two visitors see nothing of each other; an old session; a small phone and keyboard; creating an organization up to its first agreed requirement.
- `links-and-focus.spec.ts`: a link to a tab survives sign-in; impossible addresses say Not found; keyboard focus stays after sending a form; the no-role message; removals ask first; an administrator outside a project is told to join it.

Run `npm run db:seed` once first, with the variables of the same database. Sessions are cached per user in `tests/e2e/.auth/` (gitignored) because sign-in is rate-limited per IP; tests back off on "Too many attempts". If you recreate the database, delete the saved sessions first, or the main-flow test waits on a sign-in page. Last result: 25 passed (against a production build and a local Postgres 17). Start one run at a time: two together reach the sign-in limit.

`node scripts/ui-tour.mjs <baseURL> <outDir>` screenshots every workspace page at desktop light/dark and 390 px mobile and reports console errors and horizontal overflow. `node scripts/demo-video.mjs <baseURL> <out.mp4> [speed]` records a captioned walkthrough of the whole workflow at 1.25x unless told otherwise (needs ffmpeg and a freshly seeded test database; `DRY_RUN=1` checks the steps quickly).

## Manual QA checklist

Use this against a deployed QA environment after a change to the workflow:

1. Sign in as an admin, create a project and a product user.
2. As product, create a requirement; confirm the baseline CR exists in draft.
3. Submit, accept the baseline; confirm v1 and acknowledgement requests.
4. Start development; propose a standard change naming a team; confirm acceptance is blocked until that team records impact.
5. Open the same proposal in two tabs, edit in one, and confirm the other gets a conflict on save.
6. Run AI review with the provider unset; confirm the UI says it is disabled.

## Not covered

- Safari and Firefox: browser tests run in Chromium only.
- Microsoft sign-in against a live company tenant.
- Screen readers.
