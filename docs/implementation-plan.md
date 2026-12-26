# Status and roadmap

## Built

| Area | What works today |
| --- | --- |
| Access | Microsoft Entra ID sign-in and an optional password form, accounts created by an administrator, project membership, rate limits |
| Organizations | Several in one installation, each with its own people, projects and numbers. Created with a command, or on a sign-up page that is off by default |
| Demo | A landing page and a private copy of the sample for each visitor. Off by default |
| Requirements | Projects, features, requirements, stakeholders, dependencies, design references from any https link, Azure DevOps work item links |
| Changes | Baselines and proposals, revisions, team impact, accept, defer, withdraw, permanent versions, phrase-level comparison |
| Awareness | Inbox that shows what changed, notifications, acknowledgements per change and version |
| Record | Discussions, decision log, rework incidents, metrics from real records |
| AI review | On request only, through Gemini or Azure OpenAI. Findings can be dismissed or turned into a discussion |
| Quality | Unit, integration and browser tests, see [testing](testing.md) |

## Not built

- Figma or Azure DevOps API calls. Links are added by hand.
- Email and Microsoft Teams delivery
- Rich text and attachments
- Disabling an account (an administrator can remove every role and sign the person out everywhere)
- Changing a requirement's owner in the app
- Roles per project (roles apply to the whole organization)
- One person in several organizations, invitations by email, password reset, deleting an organization

## Before a first deployment

- Choose a host and verify it, see [deployment](deployment.md).
- Verify Microsoft sign-in with the company tenant, and AI review with Azure OpenAI if it is used. Gemini has been tested with sample data.
- Add continuous integration, so checks do not depend on a developer running them.
