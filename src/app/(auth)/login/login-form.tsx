"use client";

import { useState } from "react";
import { inputCls } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { tooManyAttempts } from "@/lib/retry";

/** Only same-origin paths are allowed as post-login destinations. */
function safeNext() {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/inbox";
  const u = new URL(next, window.location.origin); // also normalises "/evil.com"
  return u.origin === window.location.origin ? u.pathname + u.search + u.hash : "/inbox";
}

export function LoginForm({ microsoft, password }: { microsoft: boolean; password: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!microsoft && !password)
    return (
      <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        No sign-in method is configured. An administrator must set the Microsoft Entra ID variables (see docs/deployment.md).
      </p>
    );

  return (
    <div className="space-y-4">
      {microsoft && (
        <Button
          className="w-full"
          disabled={pending} focusableWhenDisabled
          onClick={async () => {
            setPending(true);
            setError(null);
            const { error } = await authClient.signIn.social({ provider: "microsoft", callbackURL: safeNext(), errorCallbackURL: "/login" });
            if (error) {
              setError(error.message ?? "Sign-in failed.");
              setPending(false);
            }
          }}
        >
          Sign in with Microsoft
        </Button>
      )}
      {password && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            setPending(true);
            setError(null);
            let retryAfter: string | null = null;
            const { error } = await authClient.signIn.email(
              { email: String(fd.get("email")), password: String(fd.get("password")) },
              { onError: (e) => void (retryAfter = e.response.headers.get("x-retry-after")) },
            );
            if (error) {
              setError(error.status === 429 ? tooManyAttempts(retryAfter) : "Email or password is incorrect.");
              setPending(false);
              return;
            }
            window.location.assign(safeNext());
          }}
        >
          <div className="space-y-1">
            <label htmlFor="email" className="text-xs font-medium">Email</label>
            <input id="email" name="email" type="email" autoComplete="username" required className={inputCls} />
          </div>
          <div className="space-y-1">
            <label htmlFor="password" className="text-xs font-medium">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required className={inputCls} />
          </div>
          <Button type="submit" variant={microsoft ? "outline" : "default"} className="w-full" disabled={pending} focusableWhenDisabled>
            {pending ? "Signing in…" : "Sign in with password"}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
