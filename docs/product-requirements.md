# Product requirements

Align keeps one agreed version of each requirement, and makes every later change visible, decided, and acknowledged by the people it affects. It replaces scattered documents and chat threads as the place where "what did we agree?" is answered.

Status of this document: describes what the code implements. Pilot success criteria are not defined here.

## Users and roles

Everyone belongs to one organization and sees nothing of the others. Roles apply to the whole organization (a user may hold several). Project access is separate: a user sees a project only as a member, and admins see all projects of their organization.

| Role | Purpose in Align |
| --- | --- |
| `admin` | Manages users, roles, projects and membership. Can read everything, and can decide changes when an owner is away (see [architecture](architecture.md#authorization)). |
| `product` | Creates features and requirements, records decisions. |
| `ux`, `frontend`, `backend`, `qa` | Record impact for their team on proposals. Frontend and backend can start development. |

## Core workflow

1. Product creates a requirement in a feature. This also creates its **baseline** change request (CR), in draft. Stakeholders are project members.
2. Anyone on the project refines the open proposal. Edits carry a revision number, so a stale edit is rejected rather than overwriting someone else's work.
3. The author or owner submits it for review. Named stakeholders are notified.
4. The requirement owner (or project owner, or an admin) accepts or defers it. Accepting creates the next immutable version. Deferring keeps the current version. A baseline cannot be deferred.
5. Once development starts, a change to an agreed requirement needs impact from each affected team before it can be accepted.
6. Accepted baselines and post-development changes require acknowledgement from the affected stakeholders. Acknowledging means "I have read this", not approval.

## Rules that matter to users

- **One open proposal per requirement.** A second one is refused; add the change to the open proposal instead.
- **Agreed versions never change.** Versions and audit events are append-only in the database.
- **Acknowledgement is per change and per version.** Acknowledging v2 does not count for v3.
- **Pre-development refinements notify only.** Asking people to acknowledge every refinement before build starts would cause ack fatigue, so only the baseline and post-development changes ask for acknowledgement.
- **Stale impacts are shown, not blocking.** An impact recorded against an older revision of a proposal is marked stale in the UI. It does not block acceptance.
- **Decisions are first-class.** A decision is recorded with a reason and linked requirements, separate from comment threads.
- **AI review is advisory.** It runs only when a user clicks "Run review", never changes a requirement, and never decides anything. It is off unless Gemini or Azure OpenAI is configured.

## In scope (built)

- Microsoft Entra ID sign-in (when configured) and an optional password sign-in for QA
- Projects, features, requirements, stakeholders, dependencies
- Change proposals: baseline, requirement change, design change; lightweight and standard tracks
- Impact recording, accept, defer, withdraw, acknowledgement, in-app notifications
- Requirement history, version compare (`?from&to`), change list filtered by status
- Discussions with assignment and resolution; decision log
- Rework incidents with actual hours; metrics computed from recorded data
- AI review of the open proposal or agreed version, with findings that can be dismissed or converted to a discussion
- Admin screens for members and integration status

## Out of scope or deferred

Not built, and not planned for the current milestone (see [implementation plan](implementation-plan.md)):

- Figma API, Figma webhooks, or automatic design-change detection
- Azure DevOps API reads or writes (links are manual)
- Email or Teams notification delivery, retries
- Rich text or attachments in requirement text
- Deactivating users, owner reassignment UI, per-project roles

## Non-goals

- Replacing Azure DevOps or Figma. Align records links and agreements; it does not track task state.
- Automated approval or AI-made decisions.
