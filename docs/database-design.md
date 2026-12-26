# Database design

Single Neon Postgres database per environment, managed by Drizzle (`src/db/schema.ts`, migrations in `drizzle/`).

## ER diagram

```mermaid
erDiagram
    organization ||--o{ user : has
    organization ||--o{ project : has
    organization ||--|| org_counter : "last numbers used"
    user ||--o{ user_role : has
    user ||--o{ project_member : joins
    project ||--o{ project_member : has
    project ||--o{ feature : contains
    feature ||--o{ requirement : contains
    requirement ||--o{ requirement_version : "immutable history"
    requirement |o--|| requirement_version : "current_version_id"
    requirement ||--o{ change_request : "proposals"
    change_request }o--o| requirement_version : "base_version_id"
    change_request |o--o| requirement_version : "resulting version"
    change_request ||--o{ change_impact : "per-team impact"
    change_request ||--o{ change_request_work_item : affects
    work_item_ref ||--o{ change_request_work_item : ""
    requirement ||--o{ work_item_ref : "ADO links"
    requirement ||--o{ requirement_stakeholder : ""
    requirement ||--o{ requirement_dependency : ""
    change_request ||--o{ acknowledgement : "per accepted change"
    requirement ||--o{ discussion : ""
    discussion ||--o{ discussion_reply : ""
    project ||--o{ decision : ""
    decision ||--o{ decision_requirement : ""
    requirement ||--o{ ai_review : ""
    ai_review ||--o{ ai_finding : ""
    user ||--o{ notification : receives
    project ||--o{ audit_event : "append-only"
    project ||--o{ rework_incident : ""
```

Better Auth owns `user`, `session`, `account`, `verification` and `rate_limit`.

## Key modelling decisions

1. **Stable identity vs versioned content.** `requirement` holds identity and workflow state only (number, project, feature, owner, status, `current_version_id`). All content (title, business rule, notes, acceptance criteria, design references) lives in `requirement_version` rows, which are immutable: a trigger rejects `UPDATE`/`DELETE`.
2. **Every content change is a change request — including the first baseline.** A new requirement starts with a `baseline` change request in `draft`. Drafts and pending proposals are editable (by any project member, guarded by an optimistic `revision` counter). Accepting a change request is the only way a `requirement_version` is created. This gives one workflow, one diff, one acknowledgement mechanism for baselines, requirement changes and design changes.
3. **Acceptance criteria are a JSON array of `{id, text}`** inside the version row. The `id` is a UUID that survives edits, so the diff can tell *modified* from *removed + added*. The array is only ever read and written as a whole snapshot, never queried per item, so a child table would add joins without adding integrity.
4. **Design references are snapshotted into the version** (`design_refs` JSON: any https url, label, agreed version/name stored as `figmaVersion`, screenshot URL, note). A design change after development starts is a change request of kind `design`; the agreed baseline keeps the reference that was agreed even if the live design moves on.
5. **ADO work items are not versioned.** They describe tasks, not the agreement, so they live in `work_item_ref` (unique per requirement + ADO id). A change request records which of them it affects via `change_request_work_item`.
6. **Acknowledgements are keyed by change request** (unique `change_request_id, user_id`), and each accepted change request produces exactly one version. Acknowledging v2 therefore cannot count for v3.
7. **Cross-project integrity is enforced with composite foreign keys**: child rows carry `project_id` and reference `(id, project_id)` on their parent (`feature`, `requirement`, `work_item_ref`), so a dependency, work-item link or change request cannot point into another project.
8. **Concurrency.** Accepting a change request runs in one transaction that locks the requirement row (`SELECT … FOR UPDATE`) and checks `requirement.current_version_id = change_request.base_version_id`. The loser of a race gets a conflict, never a silent overwrite. `requirement_version (requirement_id, version)` is unique as a second line of defence.
9. **Append-only audit.** `audit_event` rejects `UPDATE`/`DELETE` via trigger.
10. **Human-readable ids** (`REQ-<number>`, `CR-<number>` and decision numbers) count from 1 in each organization. `org_counter` holds the last number used; taking the next one locks that row until the transaction ends, so a refused action uses up no number.
11. **Roles apply to the whole organization** (`user_role`, many per user). Project access is via `project_member`. There is no per-project role matrix.
12. **No file storage in Postgres.** Screenshots are external URLs.
13. **Plain-text long fields.** Notes and discussion bodies are stored and rendered as plain text, which removes the HTML-sanitisation surface entirely (see `docs/decisions.md`).

14. **Organizations are separated by the database too.** `project`, `project_member`, `requirement`, `change_request` and `decision` carry `org_id` and refer to their parent by `(id, org_id)`. A person of one organization cannot join, own or be linked to a project of another, whatever the code does. Everything else hangs off a project or a person.
15. **`usage_count`** counts uses per key and time window for the public limits. Old windows are deleted.

## Integrity checklist

| Rule | Enforced by |
|---|---|
| Unique requirement, change and decision numbers | unique `(org_id, number)` + `org_counter` |
| Unique project keys | unique `(org_id, key)` |
| No references between organizations | composite FKs on `(id, org_id)` |
| Unique version per requirement | unique `(requirement_id, version)` |
| One ack assignment per user per change | unique `(change_request_id, user_id)` |
| No cross-project references | composite FKs on `(id, project_id)` |
| No orphans | FKs, `on delete restrict` for history, `cascade` only for pure children |
| Immutable versions / audit | `BEFORE UPDATE OR DELETE` triggers |
| Valid enums | Postgres enums |
| UTC timestamps | `timestamptz` everywhere |
| One open change request per requirement | partial unique index on `change_request (requirement_id)` where status is `draft` or `pending_review` |

## Migrations and triggers

- `drizzle/0000_init.sql`: full schema.
- `drizzle/0001_immutable_history.sql`: triggers that reject `UPDATE`/`DELETE` on `requirement_version` and `audit_event`; `acknowledgement` is final once acknowledged (its subject columns cannot change); change requests already `accepted`, `deferred` or `withdrawn` reject any further `UPDATE`.
- `drizzle/0002_ai_finding_related.sql`: adds `ai_finding.related_requirement`.
- `drizzle/0005_organizations.sql`: adds organizations. Existing people and work move into one organization called "My organization" and keep their numbers. The history triggers stay on throughout.
- Migrations have no down scripts. See [deployment](deployment.md#migrations).
- `acknowledgement` also stores `version_id`. Acknowledgement rows are created per accepted change and version.
