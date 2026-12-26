import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { Field, inputCls } from "@/components/shared/ui-bits";
import { signUpAction } from "@/features/organizations/actions";

export const metadata: Metadata = { title: "Create an organization" };

/** The proxy shows Not found here unless sign-up is on. */
export default function SignUpPage() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">Create your organization</h1>
          <p className="text-sm text-muted-foreground">You’ll be its first administrator.</p>
        </div>
        <ActionForm action={signUpAction} submit="Create organization" size="default" className="gap-3">
          <Field label="Organization name" htmlFor="organization">
            <input id="organization" name="organization" autoComplete="organization" required maxLength={120} className={inputCls} />
          </Field>
          <Field label="Your name" htmlFor="name">
            <input id="name" name="name" autoComplete="name" required maxLength={120} className={inputCls} />
          </Field>
          <Field label="Work email" htmlFor="email">
            <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} className={inputCls} />
          </Field>
          <Field label="Password" htmlFor="password" hint="At least 12 characters.">
            <input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={inputCls} />
          </Field>
        </ActionForm>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>This is a contest preview. Don’t enter confidential information. Agreed history can’t be deleted.</p>
          <p>
            Already have an account?{" "}
            <Link href="/login" className="text-foreground underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
