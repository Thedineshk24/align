# Architecture

## Stack

| Concern | Choice | Where |
| --- | --- | --- |
| Framework | Next.js 16 App Router, `cacheComponents` on | `next.config.ts` |
| Language | TypeScript (strict) | `tsconfig.json` |
| UI | shadcn/ui on Base UI, Tailwind CSS 4 | `src/components/ui`, `src/app/globals.css` |
| Data | Drizzle ORM over `pg` (node-postgres) on Neon; Amplify's own Postgres also works | `src/db` |
| Connections | One pool of 5 per server. With Amplify's own database, `@aws-amplifygen3/db-js` supplies short-lived passwords | `src/db/connection.ts`, `src/db/index.ts` |
| Auth | Better Auth; Microsoft Entra ID; database-backed rate limit | `src/lib/auth.ts` |
| Validation | Zod, in services | `src/features/*/service.ts`, `schemas.ts` |
| AI | Vercel AI SDK with `@ai-sdk/google` or `@ai-sdk/azure` | `src/features/ai-review/provider.ts` |

Forms are native HTML forms posting to server actions, with `useActionState` (`src/components/shared/action-form.tsx`). There is no form library. Long text is plain text; there is no editor and no HTML sanitisation layer.

## Layout

```
src/app/            routes (App Router). (auth) = login and signup, (workspace) = signed-in pages, welcome = landing page, demo = notices
src/features/       one folder per domain: service.ts (logic), actions.ts (server actions), queries.ts (reads)
src/features/access.ts   Actor (with their organization), roles, project access checks, AppError
src/features/limits.ts   countUse: limits for demos, sign-ups, AI reviews and what the public saves
src/lib/public-mode.ts   whether the demo and sign-up are on; the visitor's network address
src/db/schema.ts    Drizzle schema (source of truth); drizzle/ holds generated SQL
src/lib/action.ts   act() wrapper: auth, error mapping, revalidation
src/lib/session.ts  getActor / requireActor (cached per request)
src/proxy.ts        landing page, public pages that are off, and an optimistic redirect to /login
```

## Request path

1. `src/proxy.ts` redirects requests without a session cookie to `/login`, or shows the landing page at `/` when the demo is on. It only checks that a cookie exists. `/welcome`, `/demo/*` and `/signup` say Not found while they are turned off.
2. Pages call `requireActor()`, which resolves the Better Auth session, the user's roles and their organization.
3. Reads go through `queries.ts` and are filtered by organization and project visibility.
4. Writes are server actions that call `act(fn)`. `act` requires a signed-in actor and runs `fn(db, actor)`.
5. The service checks authorization, validates input with Zod, and writes. Expected failures are `AppError` (`forbidden`, `not_found`, `conflict`, `invalid`) and are shown to the user. Services check input with `parseInput` (`src/features/validate.ts`), which words the first problem plainly. A malformed id or a reference to something that is gone means a stale form: the user is asked to reload (`src/lib/action-error.ts`). Any other error is logged server-side and the user sees "Nothing was saved".
6. On success `act` revalidates the layout.

Services accept either the database handle or an open transaction (`Conn`), so one service can be composed into a larger transaction.

## Change acceptance

`acceptChange` (`src/features/change-requests/service.ts`) runs in one transaction:

1. Lock the change request, then the requirement (`SELECT ... FOR UPDATE`).
2. Check the caller can decide, and that the change is still open.
3. Check the caller's expected `revision` matches. A mismatch is a conflict.
4. Check `requirement.current_version_id` equals the proposal's base version. If another change was accepted first, this fails with a conflict. Two concurrent accepts: one wins (integration test).
5. For a standard-track change after development starts, require an impact row for every affected team other than product.
6. Insert the next `requirement_version` (immutable), mark the proposal accepted, point the requirement at the new version.
7. Create acknowledgements and notifications for baselines and post-development changes. Write an audit event.

If any step fails, nothing is written. This is why the app needs interactive transactions and the pooled `pg` client, rather than a stateless HTTP driver.

## Authorization

Everyone belongs to exactly one organization, and it is the outer wall: an admin sees every project **of their own organization**. Something in another organization gives the same answer as something that does not exist. Queries filter on it, and the database refuses rows that mix two organizations (see [database design](database-design.md)). `tests/integration/separation.test.ts` tries every service function with another organization's ids, and fails when a new function is not added to it.

Checks live in the services, not only in the UI. The UI hides controls using the same helpers.

| Action | Allowed for | Enforced in |
| --- | --- | --- |
| See a project and its contents | Admins of its organization; members of that project. Others get "not found" | `assertProjectAccess` |
| Manage users, roles, sessions, projects, project membership, the organization's name | Admin, in their own organization. The last admin cannot be removed | `requireRole(actor, "admin")` in `admin/service.ts` |
| Create a feature, a requirement, or record a decision | Product or admin | `requireRole(actor, "product")` |
| Propose a change, refine an open proposal, add work items, dependencies, or stakeholders | Any project member | `loadRequirement` / `loadCr`. Stakeholder add has no role check |
| Start development | Requirement owner, project owner, or frontend/backend role | `markDevelopmentStarted` |
| Submit a draft for review, withdraw a proposal | Proposal author, requirement owner, or project owner (baseline cannot be withdrawn) | `canDecide` |
| Record team impact | A member holding that team's role. **Admins do not bypass this** | `hasRole(actor, team)` |
| Accept or defer a change | Requirement owner, project owner, or an admin (for when an owner is away) | `lockForDecision` / `canDecide` |
| Mark a requirement done or reopen it | Requirement owner or project owner | `setRequirementStatus` |
| Resolve a discussion | Its author, its assignee, or the owner | `setDiscussionResolved` |
| Remove a stakeholder | Owner, or the stakeholder removing themself | `removeStakeholder` |
| Acknowledge a change | The user with a pending acknowledgement for it | `acknowledgeChange` |
| Run AI review, dismiss or convert a finding | Any project member; AI review limited to 10 runs per hour per person | `runAiReview`, `loadFinding` |
| Record rework | Any project member | `recordReworkIncident` |

## Notifications and audit

- Notifications are rows in `notification`, created in the same transaction as the event. The actor never notifies themself. There is no delivery channel beyond the app.
- Every write records an `audit_event` (append-only). Actor and time are required.

## AI review

- `configuredReviewer()` uses Gemini when `GEMINI_API_KEY` is set (`GEMINI_MODEL` changes the model), Azure OpenAI when `AZURE_RESOURCE_NAME`, `AZURE_API_KEY` and `AI_REVIEW_DEPLOYMENT` are all set, and otherwise returns `null` (`config.ts`). The UI then says the reviewer is disabled, and the service refuses to run. Nothing is simulated.
- Runs are manual. The prompt puts requirement text in delimited blocks and tells the model to treat it as data; text that imitates the block markers is escaped. Output is validated with Zod (max 12 findings) before storage, and a link to a related requirement is kept only if that requirement was in the prompt. A malformed or failed call stores an `ai_review` row with `ok = false` and the error, and changes nothing else.
- 10 reviews an hour for one person, counted before the provider is asked. Failed ones count too.
- Demos and organizations that signed up also have daily limits: 15 for one demo, 100 for all demos together, 20 for each organization that signed up, 150 for all of these together. Private organizations have only the hourly one.

## Authentication details

- `disableSignUp` is set on both password and Microsoft providers. Only existing users can sign in. Accounts come from an admin, `npm run org:create`, the sign-up page, or a new demo.
- `startSession` (`src/lib/auth.ts`) signs someone in without a password: a person in a demo, and whoever just created an organization. It has no web address. Only our own server code can call it, after its own checks.
- SSO links the Microsoft account to the admin-created user with the same email (`trustedProviders: ["microsoft"]`).
- Sessions last 7 days, refreshed daily. Auth endpoints are rate-limited in the database: 30 requests per 60 seconds per network address.
- People cannot rename themselves: Better Auth's `/update-user` is turned off (`disabledPaths`), because history identifies people by name.
- Cookies are secure when `NODE_ENV` is `production`.

## Organizations, demo and sign-up

- An organization is `private` (created by `org:create`, or existing work after the update), `signup` (created on the public page) or `demo`.
- **Demo:** the button makes a new organization with sample work through the normal services, then signs the visitor in as Bo. The bar at the top switches between the people of that demo only, and can start over with a new copy. Demo people have no password and made-up addresses.
- **Sign-up:** makes the organization and its first administrator together, or nothing. Nobody has proven their email address, so accounts made there, or by the admin of such an organization, are stored as unverified. Better Auth never links those to a Microsoft sign-in, so claiming a colleague's address leads nowhere. Sign-up also stays off while Microsoft sign-in is set up.
- **Limits** are counted in Postgres (`usage_count`), so they hold across servers. Addresses are stored only as a keyed hash. An IPv6 visitor counts by their /64, and also by the /48 around it.

  | What | One address an hour | One IPv6 /48 an hour | Everyone |
  | --- | --- | --- | --- |
  | New demos | 10 | 30 | `DEMO_DAILY_LIMIT` a day (200), at most a quarter of them in one hour |
  | New organizations | 3 | 10 | 50 a day, 15 an hour |
  | Attempts to sign up | 20 | 60 | 100 in ten minutes |
  | Saving anything | | | 500 a day for one organization, 1,500 an hour and 10,000 a day for all demos and sign-ups together |

  Also: 12 people in a demo, 50 in an organization that signed up (60 attempts to add someone a day), and 20,000 characters in one requirement.
- **Storage:** agreed history cannot be deleted, so a full database would stay full for everyone. Demos and sign-ups stop saving once the database reaches `PUBLIC_STORAGE_MB` (350); private organizations go on.
- **Caches:** the answer at `/` depends on the session, so it is sent with `Cache-Control: private, no-store`. The landing page's own address, `/welcome`, may be cached.
- The limits for one address work only when `CLIENT_IP_HEADER` names a header the host sets itself. Without it, one person can use up what is meant for everyone: new demos for an hour at a time, and for the day after about four hours.
- Demo copies and organizations are not removed automatically.

## Notes and known gaps

- Admins may accept, defer and withdraw any change (`canDecide`), but record impact only for teams they hold: impact is a team's estimate, not an administrative act.
- Offboarding: remove every role in Settings → Members and click "Sign out everywhere". A user with no roles has no access (`getActor` returns null), even if SSO still lets them sign in.
- Confirmation messages from forms that disappear after the action (accept/defer, submit, mark development started) are not shown; the page instead shows the new state (status pill, "Accepted by …" record). The proposal editor shows a persistent "Revision N saved" line.
- `next dev` logs Next 16's instant-navigation insight ("uncached data during prerendering or a navigation") for workspace routes: every page awaits the session (`getActor` → `headers()`) at its top level. This is a performance hint, not an error; `next build` is clean and `(workspace)/loading.tsx` shows a skeleton during navigation. Options if it matters: push session-dependent parts of each page into `<Suspense>` children, or `export const instant = false`. Caching the session (`use cache: private`) was rejected because it would delay role revocation.
- A signed-in person without a role is told so on the sign-in page and cannot open anything else.
- Password sign-in has two limits, both 20 attempts per 5 minutes and stored in Postgres. One is per network address (Better Auth); many users behind one office NAT share it. The other is per account (`src/lib/sign-in-limit.ts`), because the address comes from `X-Forwarded-For`, which a caller can fake on hosts that pass it through. A successful sign-in clears the account's count. The cost: someone who knows an email address can block password sign-in for it for up to 5 minutes at a time. SSO is not affected.
- "Development started" covers requirements that are in development **or done** (`developmentStarted`): changes to either need impact reviews and acknowledgements. Reopening is for continuing the work, not a condition for changing it.
- A dependency that would close a loop is refused, directly or through other requirements. Additions are checked one at a time per project.
- Work item numbers are unique per requirement **and** Azure DevOps organisation.
- "Within 24 hours" counts acknowledgements given plus those already overdue; requests that still have time left count neither way.
- Removing someone from a project also removes them as a stakeholder there and drops the acknowledgements they had not given. Notifications about a project are shown only to people who can open it. A requirement they own keeps them as owner; the project owner can decide on its changes.
