import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/shared/action-form";
import { Field, inputCls, PageHeader, Section } from "@/components/shared/ui-bits";
import { ROLES } from "@/db/schema";
import { isAdmin } from "@/features/access";
import { createUserAction, revokeSessionsAction, setMemberAction, setRolesAction } from "@/features/admin/actions";
import { getMembersAdmin } from "@/features/admin/queries";
import { passwordLoginEnabled } from "@/lib/auth";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage() {
  const actor = await requireActor();
  if (!isAdmin(actor)) notFound();
  const { users, projects } = await getMembersAdmin();
  return (
    <>
      <PageHeader title="Members" meta={<span>Only administrators see this page. There is no self-registration.</span>} />
      <div className="space-y-10 p-6">
        <Section title={`People (${users.length})`}>
          <div className="relative overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr><th scope="col" className="px-3 py-2 font-medium">Name</th><th scope="col" className="px-3 py-2 font-medium">Sign-in</th><th scope="col" className="px-3 py-2 font-medium">Roles</th><th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2"><p className="font-medium">{u.name}</p><p className="text-xs text-muted-foreground">{u.email}</p></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{u.signIn.join(", ") || "not yet (SSO links on first sign-in)"}</td>
                    <td className="px-3 py-2">
                      <ActionForm action={setRolesAction} submit="Save roles" variant="outline" size="xs" hideSuccess confirmWithout="roles" confirm={`Remove every role from ${u.name}? They will not be able to open Align any more.`} className="flex-row flex-wrap items-center gap-3">
                        <input type="hidden" name="userId" value={u.id} />
                        {ROLES.map((r) => (
                          <label key={r} className="flex items-center gap-1 text-xs">
                            <input type="checkbox" name="roles" value={r} defaultChecked={u.roles.includes(r)} className="size-3.5" />{r}
                          </label>
                        ))}
                      </ActionForm>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <ActionForm action={revokeSessionsAction} submit="Sign out everywhere" variant="ghost" size="xs" confirm={`Sign ${u.name} out of every session?`}>
                        <input type="hidden" name="userId" value={u.id} />
                      </ActionForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Add a person">
          <ActionForm action={createUserAction} submit="Create user" resetOnSuccess className="max-w-xl">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="u-name"><input id="u-name" name="name" required maxLength={120} className={inputCls} /></Field>
              <Field label="Work email" htmlFor="u-email" hint="Must match their company SSO email."><input id="u-email" name="email" type="email" required className={inputCls} /></Field>
            </div>
            <fieldset><legend className="text-xs font-medium">Roles</legend>
              <div className="mt-1 flex flex-wrap gap-3">{ROLES.map((r) => <label key={r} className="flex items-center gap-1 text-sm"><input type="checkbox" name="roles" value={r} className="size-4" />{r}</label>)}</div>
            </fieldset>
            {passwordLoginEnabled && (
              <Field label="Initial password (QA only, optional)" htmlFor="u-pass" hint="Password sign-in is enabled in this environment. At least 12 characters.">
                <input id="u-pass" name="password" type="password" autoComplete="new-password" minLength={12} className={inputCls} />
              </Field>
            )}
          </ActionForm>
        </Section>

        <Section title="Project membership">
          <div className="grid gap-6 md:grid-cols-2">
            {projects.map((p) => (
              <div key={p.id} className="rounded-md border p-3">
                <p className="mb-2 font-medium">{p.key} · {p.name}</p>
                <ul className="space-y-1 text-sm">
                  {users.map((u) => {
                    const member = p.memberIds.includes(u.id);
                    return (
                      <li key={u.id} className="flex items-center gap-2">
                        <span className="flex-1">{u.name}{u.id === p.ownerId && <span className="ml-1 text-xs text-muted-foreground">(owner)</span>}</span>
                        {u.id !== p.ownerId && (
                          <ActionForm action={setMemberAction} submit={member ? "Remove" : "Add"} variant={member ? "ghost" : "outline"} size="xs" hideSuccess confirm={member ? `Remove ${u.name} from ${p.key}? They can no longer open it, and anything they still had to acknowledge there is dropped.` : undefined}>
                            <input type="hidden" name="projectId" value={p.id} />
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="member" value={String(!member)} />
                          </ActionForm>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
