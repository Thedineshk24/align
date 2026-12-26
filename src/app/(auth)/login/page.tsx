import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/shared/ui-bits";
import { microsoftConfigured, passwordLoginEnabled } from "@/lib/auth";
import { demoMode, signupOpen } from "@/lib/public-mode";
import { signedInWithoutAccess } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** Streamed in, so the page itself stays static. */
async function NoAccessNotice() {
  const email = await signedInWithoutAccess();
  if (!email) return null;
  return (
    <Notice tone="amber">
      You are signed in as <span className="font-medium wrap-anywhere">{email}</span>, but this account has no access yet. Ask an administrator to give it a role, or sign in with another account.
    </Notice>
  );
}

export default function LoginPage() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">Sign in to Align</h1>
          {signupOpen() ? (
            <p className="text-sm text-muted-foreground">
              New here?{" "}
              <Link href="/signup" className="text-foreground underline underline-offset-2">
                Create an organization
              </Link>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Internal tool. Accounts are created by an administrator.</p>
          )}
        </div>
        <Suspense>
          <NoAccessNotice />
        </Suspense>
        <LoginForm microsoft={microsoftConfigured} password={passwordLoginEnabled} />
        {demoMode() && (
          <p className="text-sm">
            <Link href="/welcome" className="underline underline-offset-2">
              What is Align? Try the demo
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
