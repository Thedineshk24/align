# Align

**You built what was agreed. Then it changed, and nobody told you.**

Align is a requirements workspace for product, UX, frontend, backend and QA teams. It keeps one agreed version of every requirement, shows exactly what changed, and records who has read it.

![The inbox of a backend developer: a refund rule changed from 7 to 14 days and waits to be acknowledged](docs/images/inbox.png)

## How it works

1. **Agree.** Write down the rule and agree on it. That version is saved, and nobody can quietly edit it.
2. **Change.** Anyone in the project can propose a change. The teams it touches say what it costs before the owner decides.
3. **Confirm.** Everyone affected sees the old and the new words, and confirms they have read them. Align keeps the record.

![A proposed change: the new words are marked, with the expected effort and the decision beside them](docs/images/change.png)

## What is in it

- **Requirements** grouped by project and feature, with an owner, stakeholders, acceptance criteria, design links (Figma, Claude, ChatGPT, prototypes or any https link) and Azure DevOps work items.
- **Change requests** with one flow for everything: propose, refine, submit, record each team's impact, accept or defer.
- **An inbox** that shows what changed, not only that something did.
- **Permanent history.** The database itself refuses to edit or delete agreed versions, decided changes and the audit log.
- **Discussions, a decision log and rework metrics** from real records.
- **AI review on request**, through Gemini or Azure OpenAI. It points out gaps and never changes a requirement.
- **Several organizations** in one installation. Each has its own people, projects and numbering, and sees nothing of the others.

Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Drizzle ORM on Postgres, and Better Auth.

## Try the demo

With `DEMO_MODE=true`, visitors get a landing page and a **Try the demo** button. No account is needed. Each visitor gets a private copy of the sample.

![The landing page](docs/images/landing.png)

1. You start as **Bo**, a backend developer. The refund rule changed from 7 to 14 days: press **Acknowledge**.
2. Switch to **Priya**, the product owner, in the bar at the top. Open the change to **Workshop capacity** and accept it.
3. Switch to **Quinn**, a tester, to see that change waiting to be read.
4. Switch to **Admin** to add people and give them roles.

## Quickstart

Requirements: Node.js 20.9 or later (Next.js 16 minimum), npm, and a Postgres database. The project is set up for [Neon](https://neon.tech): create a branch named `qa` for the app and `qa-test` for the tests.

```bash
npm install
cp .env.example .env.local      # then fill in the values (see the file for each name)
npm run db:migrate              # applies drizzle/ migrations to the branch in DATABASE_URL_UNPOOLED
npm run db:seed                 # sample project, people and requirements (refuses to run outside `qa`, `qa-test` or a database on this computer)
npm run dev                     # http://localhost:3000
```

People sign in with Microsoft Entra ID (`MICROSOFT_*`), or with a password when `AUTH_PASSWORD_LOGIN=true`. An admin creates users in **Settings → Members**.

To start with your own organization instead of the sample, run `npm run org:create`. It asks for the organization's name and its first administrator, and that person adds everyone else.

The public pages are off unless you turn them on:

| Setting | What visitors get |
| --- | --- |
| `DEMO_MODE=true` | The landing page and the demo described above |
| `PUBLIC_SIGNUP=true` | **Create an organization** at `/signup`. Needs password sign-in, and stays off when Microsoft sign-in is set up |

Read [Deployment](docs/deployment.md) before you turn them on for the internet: they come with limits that need two settings of their own.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run typecheck` | `next typegen` then `tsc --noEmit` |
| `npm run lint` | ESLint (`eslint.config.mjs`) |
| `npm test` | Vitest: unit tests and integration tests (integration uses the `qa-test` branch only) |
| `npm run test:e2e` | Playwright browser tests against a seeded `qa-test` branch or a database on this computer |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations (direct connection) |
| `npm run db:seed` | Add the sample "Events" project, its people and requirements. Safe to run twice |
| `npm run org:create` | Create an organization and its first administrator |
| `npm run db:inspect` | Read-only: endpoint, table counts, migration count, database size |

## Tests

| Layer | Tests |
| --- | --- |
| Unit | 77 |
| Integration, on a real Postgres database | 115 |
| Browser | 23 |

They cover, among other things, two people accepting the same change at once, one organization trying every service function with another one's ids, and visitors trying to use up what is meant for everyone. See [Testing](docs/testing.md).

## Documentation

- [Product requirements](docs/product-requirements.md): users, roles, workflow, scope
- [Architecture](docs/architecture.md): stack, request path, authorization rules
- [Database design](docs/database-design.md): schema, ER diagram, integrity rules
- [Decisions](docs/decisions.md): why things are the way they are
- [Testing](docs/testing.md): test layers and the database guard
- [Deployment](docs/deployment.md): environments, configuration, migrations
- [Status and roadmap](docs/implementation-plan.md): what is built, what is deferred

Environment variables are listed in [`.env.example`](.env.example).

## Constraints to know

- Plain text only: no rich text or HTML in requirement or discussion fields.
- In-app notifications only. No email or Microsoft Teams delivery.
- Azure DevOps and design references are manual links. Align does not call their APIs or detect changes in them.
- Timestamps are shown in UTC.
- Dark mode follows the operating system (`prefers-color-scheme`).

## License

[MIT](LICENSE)
