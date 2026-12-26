import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader, Pill } from "@/components/shared/ui-bits";
import { isAdmin } from "@/features/access";
import { aiConfig } from "@/features/ai-review/config";
import { microsoftConfigured, passwordLoginEnabled } from "@/lib/auth";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const actor = await requireActor();
  if (!isAdmin(actor)) notFound();
  const ai = aiConfig();
  const ours = actor.orgKind === "private"; // strangers need not know which model we pay for
  const rows: [string, boolean, string][] = [
    ["Microsoft Entra ID (SSO)", microsoftConfigured, microsoftConfigured ? "Existing users sign in with company SSO." : "Not configured. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET and MICROSOFT_TENANT_ID."],
    ["Password sign-in", passwordLoginEnabled, passwordLoginEnabled ? "Enabled (AUTH_PASSWORD_LOGIN=true). Intended for QA without SSO; disable once SSO works." : "Disabled."],
    ["AI requirement reviewer", ai !== null, ai ? `${ai.provider === "gemini" ? "Google Gemini" : "Azure OpenAI"}${ours ? ` ${ai.provider === "gemini" ? "model" : "deployment"} “${ai.model}”` : ""}. Runs only when someone clicks “Run review”, which sends that requirement’s text, and the title and rule of others in its feature, to ${ai.provider === "gemini" ? "Google" : "Azure"}.` : "Disabled: no approved provider configured. Core workflow does not depend on it."],
    ["Azure DevOps", false, "Manual links only (work item URL, optional title/type). No API credentials configured; Align never creates or changes ADO items."],
    ["Design links", false, "Manual links to Figma, Claude, ChatGPT, prototypes or any https page, with a recorded version label. No automatic change detection."],
    ["Email / Microsoft Teams", false, "Not configured. Notifications are in-app only."],
  ];
  return (
    <>
      <PageHeader title="Integrations" meta={<span>{ours ? "Read-only status. Configuration lives in environment variables (see docs/deployment.md)." : "Read-only status."}</span>} />
      <ul className="divide-y p-6">
        {rows.map(([name, on, detail]) => (
          <li key={name} className="flex items-start gap-3 py-3">
            <Pill tone={on ? "green" : "neutral"}>{on ? "Active" : "Off"}</Pill>
            <div><p className="text-sm font-medium">{name}</p><p className="text-sm text-muted-foreground">{detail}</p></div>
          </li>
        ))}
      </ul>
    </>
  );
}
