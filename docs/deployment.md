# Deployment

Align runs on any Node host that can reach its Postgres database. The repository is set up for [AWS Amplify](#aws-amplify). The Amplify preview was checked on AWS in January 2027: the demo, its visitor limits and an AI review.

## AWS Amplify

[`amplify.jsonc`](../amplify.jsonc) sets up the site on Amplify Gen 3. The database is on Neon. Create the app in the AWS region of the Neon project.

Needs AWS CLI 2 with the `aws amplifygen3` commands, and Node.js 22.12 or later. Commands act on the `preview` environment unless you add `-e production`; each environment has its own variables and secrets.

**The database**

The contest site shares the `qa-test` branch in `.env.test.local`; there is no separate live database. While the site is up, run the integration and browser tests on a database on this computer, not on `qa-test`: they add and delete data and use up its free allowance. For real use, give the site a branch of its own.

Before deploying a version with a new migration, apply it. Amplify does not do that for a database elsewhere. The command prints the endpoint and branch:

```bash
node --env-file=.env.test.local node_modules/drizzle-kit/bin.cjs migrate
```

**The site**

1. `aws amplifygen3 app list` shows whether you are signed in, and to which account's apps. Check that none is already called `align`.
2. `aws amplifygen3 create` makes the app from `amplify.jsonc`.
3. Set the variables. The first three are secrets, and never shown. The second takes the pooled address from `.env.test.local`; the third asks for the key:

   ```bash
   openssl rand -base64 32 | aws amplifygen3 var set BETTER_AUTH_SECRET --secret
   node --env-file=.env.test.local -p process.env.DATABASE_URL | aws amplifygen3 var set DATABASE_URL --secret
   aws amplifygen3 var set GEMINI_API_KEY --secret
   aws amplifygen3 var set AUTH_PASSWORD_LOGIN true
   aws amplifygen3 var set DEMO_MODE true              # public pages: only for a public site
   aws amplifygen3 var set PUBLIC_SIGNUP true
   aws amplifygen3 var set CLIENT_IP_HEADER cloudfront-viewer-address
   ```

4. `aws amplifygen3 deploy` builds and prints the address.
5. `aws amplifygen3 var set BETTER_AUTH_URL <that address, without a slash at the end>`, then deploy again. Sign-in, the demo and sign-up may not work before this.
6. Check the site, then the same for `production`. With the same `DATABASE_URL`, both environments share accounts and data.

Good to know:

- **Neon's free plan** (read in December 2026): 100 compute-unit hours and 5 GB of traffic a month, for **all branches of the project together**, so tests use them up too. When they run out, the database stops until the next month. A branch can hold 1 GB. The database sleeps after 5 quiet minutes, and the next visit wakes it.
- **Amplify's free plan:** 5 processor hours a month for builds and visits together. When they run out the site stops; nothing is billed.
- **Time limit:** a request may take 60 seconds. An AI review stops itself after 45.
- **`CLIENT_IP_HEADER`:** set it to `cloudfront-viewer-address`. AWS sets this header itself: in a test in January 2027, a made-up value sent by the visitor was replaced. `true-client-ip` and `x-client-ip` are passed on as sent, so never use those.

### Amplify's own database instead

Align also runs on the Postgres 17 database Amplify can keep beside the site. Leave `DATABASE_URL` out and add this to `amplify.jsonc`, next to `deploy`. Align signs people in itself, so Amplify's own sign-in stays closed:

```jsonc
"backend": { "auth": { "emailAndPassword": { "enabled": false } } }
```

- Without `DATABASE_URL` the app finds that database by itself and asks AWS for a short-lived password at each new connection (`src/db/connection.ts`).
- Amplify applies `migrations/` before it builds. Those files are copies: `npm run db:generate` makes them from `drizzle/`, and a test fails when they differ. Never edit one that has been deployed.
- The database has a public address. Every table has row-level security and no policy, so only the app, which owns the tables, sees any rows. A new table needs `ENABLE ROW LEVEL SECURITY` in its migration; a test checks this.
- Free: 100 database units a month (200 hours awake at the smallest size) and 1 GB. After 7 days without use it is paused, and a visit does not wake it: `aws amplifygen3 backend resume`.
- Taking the block out again and deploying deletes that database and everything in it.

This variant was checked on a computer, not on AWS: the Amplify build, all browser tests against it in Amplify's local emulator with this database, and the migrations on Postgres 17 as an ordinary database user.

## Environments

| Environment | Neon branch | Purpose |
| --- | --- | --- |
| Production | `production` | Reserved, empty |
| QA | `qa` (child of `production`) | App and sample data |
| Test | `qa-test` | Integration and browser tests, see [testing](testing.md). Also the contest site while it is up |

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
- Current migrations: `0000_init` (schema), `0001_immutable_history` (append-only triggers on `requirement_version`, `audit_event`, `acknowledgement` and decided `change_request`), `0002_ai_finding_related` (adds `related_requirement`), `0003_truncate_guard`, `0004_work_item_org` (adds the Azure DevOps organisation to work item links and fills it in from their addresses), `0005_organizations` (adds organizations, moves existing work into one called "My organization"; rename it in Settings → Members), `0006_row_level_security` (closes every table to anyone but its owner, which is the app). `qa` and `production` have not been updated yet: run `npm run db:migrate` before serving this version there.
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

- The deployment on Amplify itself, a domain of your own, and the Entra app registration.
- Backups beyond Neon's own branch and restore features.
- Monitoring and alerting.
- Sample data can only be added to `qa`, `qa-test` or a database on this computer (`npm run db:seed`). Anywhere else, `npm run org:create` makes the first organization and its administrator.
- Removing old demo copies. Each stays in the database; `DEMO_DAILY_LIMIT` limits how fast they add up.
