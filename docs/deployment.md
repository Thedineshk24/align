# Deployment

Align runs on any Node host that can reach its Postgres database. No host-specific configuration is in the repository, and no public deployment has been verified yet.

## Environments

| Environment | Neon branch | Purpose |
| --- | --- | --- |
| Production | `production` | Reserved for the live app |
| QA | `qa` (child of `production`) | App and sample data |
| Test | `qa-test` | Integration and browser tests only, see [testing](testing.md) |

Link your own Neon project with the Neon CLI; the link is stored in `.neon`, which is not committed. `neon.ts` sets branch expiry (7 days for new non-default branches).

## Configuration

Set every variable in [`.env.example`](../.env.example) for the target environment. Per environment:

- `BETTER_AUTH_URL` must be the public origin users type in (`https://...`, no trailing slash). Cookies are marked secure when `NODE_ENV=production`, so production must be served over HTTPS.
- `BETTER_AUTH_SECRET` must be unique per environment and never reused between QA and production.
- `DATABASE_URL` (pooled) for the running app; `DATABASE_URL_UNPOOLED` (direct) for migrations.
- Microsoft SSO: register the app in Entra ID as a single-tenant application. The redirect URI is `<BETTER_AUTH_URL>/api/auth/callback/microsoft` (Better Auth default path; not verified against a live tenant). Set `MICROSOFT_TENANT_ID` to the company tenant GUID, never `common`.
- `AUTH_PASSWORD_LOGIN` must be `false` wherever SSO works. `true` shows a password form and is for QA only.
- Public pages: `DEMO_MODE=true` turns on the landing page and the demo, `PUBLIC_SIGNUP=true` the sign-up page. Leave both empty for a company's own installation. The landing page is made during the build, so `DEMO_MODE`, `PUBLIC_SIGNUP`, `AUTH_PASSWORD_LOGIN`, `MICROSOFT_CLIENT_ID`, `DEMO_VIDEO_URL` and `SOURCE_CODE_URL` must be set **for the build as well as for the running app**. Build again after changing them.
- **Run the app in the same region as its database.** Starting a demo asks the database about 470 things, one after the other: about a second within one region, more than half a minute between distant ones. Hosts often stop a request by then.
- `CLIENT_IP_HEADER` must name a header that the host itself sets and a visitor cannot fake. Check this on the real host. A wrong name lets one visitor avoid the limits for one address, or counts everyone as one visitor.
- `PUBLIC_STORAGE_MB` must be clearly below the storage the database plan allows. Demos and sign-ups stop saving there, so private organizations keep the rest. When it is reached, raise the plan and this number, or start with a new database.
- If a content delivery network sits in front of the app, check that it respects `Cache-Control: private` on `/`: open `/` with and without a session.
- AI review: set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`), or all three `AZURE_*`/`AI_REVIEW_DEPLOYMENT` variables, or none. A review sends the requirement's text to that provider; on a Gemini key without billing, Google may use it to improve its products, so use sample data only. The Integrations page (admin) shows what is active.

Do not commit `.env*` files. Neon's CLI (`neon env pull`, `neon deploy`) rewrites `.env.local` and can remove values you added by hand; keep a copy of your variables before running it.

## Release steps

1. Run `npm run typecheck`, `npm run lint`, and `npm test` against `qa-test` (see [testing](testing.md)).
2. Apply migrations to the target branch: `npm run db:migrate` with `DATABASE_URL_UNPOOLED` pointing at that branch. `drizzle.config.ts` prints the endpoint and branch before it runs; check them.
3. Build and deploy: `npm run build`, then `npm run start` on a Node host, or the host's Next.js deployment.
4. Smoke test: sign in, open `/inbox`, open one requirement, and check `/settings/integrations` shows the expected integrations as active or off.

Run migrations before the new code is served, so the new code never runs against an old schema.

The update to organizations (`0005`) is the exception to "one release backward-compatible": the version before it cannot save new people, projects, requirements, changes or decisions once it has run. Stop the old version, migrate, then start the new one.

## Migrations

- Migrations live in `drizzle/`, generated from `src/db/schema.ts` with `npm run db:generate`.
- Current migrations: `0000_init` (schema), `0001_immutable_history` (append-only triggers on `requirement_version`, `audit_event`, `acknowledgement` and decided `change_request`), `0002_ai_finding_related` (adds `related_requirement`), `0003_truncate_guard`, `0004_work_item_org` (adds the Azure DevOps organisation to work item links and fills it in from their addresses), `0005_organizations` (adds organizations, moves existing work into one called "My organization"; rename it in Settings → Members). `qa` and `production` have not been updated yet: run `npm run db:migrate` before serving this version.
- **There are no down migrations.** To undo a schema change, write a new forward migration.
- The immutability triggers mean corrections to agreed versions or audit events cannot be made with `UPDATE` or `DELETE`, even by a database administrator, without first dropping the trigger. Plan data fixes accordingly and record any such trigger change as a migration.

## Rollback

- **Application:** redeploy the previous build. Migrations are forward-only, so keep schema changes backward-compatible for one release where possible (add columns, then start using them).
- **Database:** Neon branches can be restored or reset, but this is a manual, data-losing step for `qa`. Do not use it on a branch that holds data you need.
- **Stuck pool or connection errors:** check the pooled URL host contains `-pooler`. Pool size is 5 per instance (`src/db/index.ts`).

## Health and checks

- `npm run db:inspect` (read-only) reports the endpoint, branch, table counts, applied migration count and database size. It never prints the URL.
- Admin Integrations page: shows which integrations are configured. It does not test connectivity.
- There is no health endpoint, log shipping, or alerting in the repo. Not verified in any host.

## Not verified or not built

- Production hosting, domain, TLS setup, and the Entra app registration.
- Backups beyond Neon's own branch and restore features.
- Monitoring and alerting.
- Sample data can only be added to `qa`, `qa-test` or a database on this computer (`npm run db:seed`). Anywhere else, `npm run org:create` makes the first organization and its administrator.
- Removing old demo copies. Each stays in the database; `DEMO_DAILY_LIMIT` limits how fast they add up.
