# Align

Align is a requirements workspace for product, UX, frontend, backend and QA teams. Each requirement has one agreed version. Every later change is a proposal that is reviewed, decided, and acknowledged by the people it affects, and the history is kept.

It is built with Next.js 16 (App Router), TypeScript, Drizzle ORM on Neon Postgres, and Better Auth.

## Quickstart

Requirements: Node.js 20.9 or later (Next.js 16 minimum), npm, and a Postgres database. The project is set up for [Neon](https://neon.tech): create a branch named `qa` for the app and `qa-test` for the integration tests.

```bash
npm install
cp .env.example .env.local      # then fill in the values (see the file for each name)
npm run db:migrate              # applies drizzle/ migrations to the branch in DATABASE_URL_UNPOOLED
npm run db:seed                 # sample project, people and requirements (refuses to run outside the `qa` branch)
npm run dev                     # http://localhost:3000
```

Sign-in needs either Microsoft Entra ID (`MICROSOFT_*`) or `AUTH_PASSWORD_LOGIN=true` for local QA. There is no public sign-up: an admin creates users in **Settings → Members**.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run typecheck` | `next typegen` then `tsc --noEmit` |
| `npm run lint` | ESLint (`eslint.config.mjs`) |
| `npm test` | Vitest: unit tests and integration tests (integration uses the `qa-test` branch only) |
| `npm run test:e2e` | Playwright browser tests against the seeded `qa` branch |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations (direct connection) |
| `npm run db:seed` | Add the sample "Events" project, its people and requirements. Safe to run twice |
| `npm run db:inspect` | Read-only: endpoint, table counts, migration count, database size |

## What the product does

- Requirements are grouped by project and feature. Each has an owner, stakeholders, acceptance criteria, design references (Figma, Claude, ChatGPT, prototypes or any https link), and linked Azure DevOps work items (manual links only).
- Changes go through change requests (CR-n). Baselines, requirement changes and design changes all use the same flow: propose, refine, submit, record team impact, accept or defer.
- Accepting a change creates the next immutable version. Stakeholders acknowledge changes that matter (see the decision log).
- Discussions, a decision log, rework tracking, metrics from real records, and an optional AI reviewer that runs only on demand.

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
