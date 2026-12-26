# Decisions

Short ADRs. Each records a choice that is not obvious from the code. Status is **Accepted** unless noted.

## 1. Every content change is a change request, including the first baseline

- **Context:** Baselines, requirement changes and design changes need the same review, diff and acknowledgement. Separate flows drift.
- **Decision:** A new requirement starts with a `baseline` CR in draft. Only accepting a CR creates a `requirement_version`.
- **Consequences:** One workflow for everything. The baseline needs its own acceptance step, which is slightly more work for the first version.

## 2. One open change request per requirement

- **Context:** Two open proposals on the same requirement race to be accepted and leave the second with a stale base.
- **Decision:** A partial unique index allows one CR in `draft` or `pending_review` per requirement. A second proposal is refused with a pointer to the open one.
- **Consequences:** Refinements go into the same proposal. Reviewers never compare two competing proposals.

## 3. Optimistic `revision` on edits and accept

- **Context:** Several people may edit the same proposal.
- **Decision:** Each edit and accept sends the revision it saw. A mismatch returns a conflict and asks the user to reload.
- **Consequences:** No silent overwrite. Users must reload after a conflict.

## 4. Accept runs in one transaction with `FOR UPDATE` and a base-version check

- **Context:** Two accepts for one requirement must not both produce a version.
- **Decision:** Lock the CR and requirement, re-check the base version, and write the version, decision, pointer and acknowledgements together.
- **Consequences:** Requires interactive transactions, so the app uses the `pg` pool rather than a stateless driver (see 14). One loser gets a conflict.

## 5. Acknowledgements only for baselines and post-development changes

- **Context:** Asking people to acknowledge every refinement before build causes ack fatigue, and acknowledgements stop meaning anything.
- **Decision:** Pre-development refinements notify stakeholders only. Baselines and changes after development starts create acknowledgements.
- **Consequences:** Before development, nobody is formally on record for refinements. The decision log and history still show them.

## 6. Post-development standard changes need every affected team's impact

- **Context:** Engineers need to size a change before it lands on an in-flight requirement.
- **Decision:** A standard-track change after development starts must name affected teams, and each named team (other than product) must record an impact.
- **Consequences:** Accepting late changes is slower by design. Impacts recorded against older revisions are shown as stale but do not block acceptance, so a small edit does not force every team to re-estimate.

## 7. Acknowledgement is not approval, and is per change and version

- **Context:** "Approved" implies a decision that the acknowledging person did not make.
- **Decision:** An acknowledgement records that the person read the change. It is keyed by change request and user, and acknowledging v2 does not count for v3. Once given, it is final (database trigger).
- **Consequences:** The UI and copy must say "acknowledge". The decision owner, not the acknowledger, accepts.

## 8. Composite foreign keys prevent cross-project and cross-requirement references

- **Context:** Application checks alone can be bypassed by a bug in one service.
- **Decision:** Child rows carry `project_id` and reference `(id, project_id)` on parents, so a dependency or work-item link cannot cross projects.
- **Consequences:** Slightly more verbose schema. Errors surface as Postgres foreign-key violations, which services map to user messages.

## 9. Plain text instead of a rich-text editor

- **Context:** Rich text needs an editor, HTML sanitisation and a stored format that other tools must parse.
- **Decision:** Requirement notes, business rules and discussion bodies are plain text. Rendering is escaped by React.
- **Consequences:** No formatting or embedded images in text. The HTML-sanitisation attack surface does not exist. Screenshots are external links.

## 10. Native forms with server actions, no form library

- **Context:** Forms are few, and each submits to one server action.
- **Decision:** Native `<form>` posting to server actions, with `useActionState` for pending and error state. No React Hook Form.
- **Consequences:** Less client code and no second validation layer; Zod in services is the only validation.

## 11. Operating-system dark mode

- **Context:** The team uses the OS theme; a manual toggle adds code and state.
- **Decision:** `prefers-color-scheme` drives the theme in CSS. There is no toggle.
- **Consequences:** Users cannot override the theme in the app.

## 12. In-app notifications only

- **Context:** Email and Teams delivery need credentials, retries, and sender setup that are not yet approved.
- **Decision:** Notifications are stored rows shown in the inbox. No outbound messages. The inbox lists each change once: under the action it needs, otherwise once in Notifications with its older updates folded in. The unread badge counts the same way.
- **Consequences:** Users must open Align to see them. Delivery integrations are deferred (see the implementation plan).

## 13. Azure DevOps items and design references are manual links

- **Context:** API access and credentials are not set up, and automatic sync would need careful permission design.
- **Decision:** Users paste ADO work-item URLs and design links. Designs may live anywhere (Figma, Claude, ChatGPT, prototypes), so any https address is accepted; addresses containing a user name or hidden characters, or missing the `//`, are refused because they do not open where they appear to. Screenshot links follow the same rule. Align shows the tool or host next to each link, stores the link and never calls it.
- **Consequences:** Design changes are recorded by hand, with the agreed version label snapshotted into the version.

## 14. node-postgres (`pg`) instead of the Neon serverless driver

- **Context:** Decision 4 needs interactive transactions (reads, then conditional writes, in one transaction). Neon's HTTP driver supports only non-interactive transactions; `pg` supports interactive ones.
- **Decision:** `pg` with `attachDatabasePool` for app traffic over the pooled URL. Migrations use the direct URL (`DATABASE_URL_UNPOOLED`).
- **Consequences:** The pool must be closed correctly on suspend (handled by `attachDatabasePool`). Two connection strings must be kept in sync per environment.

## 15. Separate `qa-test` Neon branch for integration tests

- **Context:** Integration tests create and mutate rows; running them against `qa` would pollute the seeded QA data.
- **Decision:** Tests run only on branch `qa-test`. `tests/db-guard.ts` refuses to run if `NEON_BRANCH` is not `qa-test`. Browser tests follow the same rule, or use a database on this computer.
- **Consequences:** Test data is isolated. Schema changes must be applied to `qa-test` too.

## 16. Timestamps rendered in UTC

- **Context:** Server rendering in a local time zone causes hydration mismatches and confusion across the team.
- **Decision:** All displayed times are UTC and labelled as such.
- **Consequences:** Users see UTC, not local time. Acceptable for a small internal team; revisit if it causes confusion.

## 17. Admin-created accounts only; no public registration

Still the default. Decision 19 adds a sign-up page that an owner can turn on.

- **Context:** The workspace holds internal product decisions.
- **Decision:** Sign-up is disabled for both password and Microsoft providers. Admins create users in Settings → Members. SSO links to an existing user by email.
- **Consequences:** Onboarding needs an admin step. An SSO user not created in Align cannot sign in.

## 18. Organizations share one database, separated by rows and paired keys

- **Context:** A public installation needs separate groups of people: visitors of the demo, and organizations that sign up. An admin used to see every project.
- **Decision:** Each person belongs to one organization. Every query and service checks it, and foreign keys on `(id, org_id)` make the database refuse a mix. A database per organization, and Postgres row-level security, were not chosen: the first cannot be created on a button press, and the second needs a setting on every pooled connection.
- **Consequences:** A new service function must check the organization; a test fails until it is covered. A person with two organizations needs two email addresses.

## 19. A demo and a sign-up page, both off by default

- **Context:** Judges and other visitors need to try Align without asking for an account. Agreed history cannot be deleted, so a shared demo account would fill up with other people's work.
- **Decision:** Every visitor gets a private copy of the sample, made by the normal services. Sign-up creates an organization and its first administrator. A company's own installation has neither, unless its owner turns them on.
- **Consequences:** Public use needs limits (see [architecture](architecture.md#organizations-demo-and-sign-up)). Email addresses are not verified, because Align sends no email.
