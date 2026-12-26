"use client";

import { type ReactNode, useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import { cn } from "@/lib/utils";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * A form bound to a server action. The submit button is disabled while pending,
 * which prevents duplicate submissions, but keeps the keyboard focus; results are announced to screen readers.
 */
export function ActionForm({
  action,
  children,
  className,
  submit,
  variant = "default",
  size = "sm",
  resetOnSuccess = false,
  hideSuccess = false,
  confirm,
  confirmWithout,
}: {
  action: Action;
  children?: ReactNode;
  className?: string;
  submit?: ReactNode;
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
  size?: "sm" | "default" | "xs";
  resetOnSuccess?: boolean;
  hideSuccess?: boolean;
  /** Ask before submitting (irreversible actions). */
  confirm?: string;
  /** Ask only when no field with this name is filled in or ticked. */
  confirmWithout?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const resetting = useRef(false);
  // React empties a form after every action, refused ones included. Keep what was typed: only the
  // reset below is let through. (A native listener, because React does not run onReset for its own reset.)
  useEffect(() => {
    const form = ref.current;
    const keep = (e: Event) => {
      if (e.target === form && !resetting.current) e.preventDefault();
    };
    form?.addEventListener("reset", keep);
    return () => form?.removeEventListener("reset", keep);
  }, []);
  useEffect(() => {
    if (!state?.ok || !resetOnSuccess) return;
    resetting.current = true;
    ref.current?.reset();
    resetting.current = false;
  }, [state, resetOnSuccess]);

  return (
    <form
      ref={ref}
      action={formAction}
      className={cn("flex flex-col gap-2", className)}
      onSubmit={(e) => {
        const ask = confirm && !(confirmWithout && new FormData(e.currentTarget).has(confirmWithout));
        if (ask && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {submit !== undefined && (
        <div className="flex items-center gap-2">
          <SubmitButton variant={variant} size={size}>
            {submit}
          </SubmitButton>
        </div>
      )}
      <FormMessage state={state} hideSuccess={hideSuccess} />
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "default",
  size = "sm",
  busy = "Working…",
  className,
}: {
  children: ReactNode;
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
  size?: "sm" | "default" | "xs" | "lg";
  busy?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending} focusableWhenDisabled aria-busy={pending} className={className}>
      {pending ? busy : children}
    </Button>
  );
}

function FormMessage({ state, hideSuccess }: { state: ActionState; hideSuccess: boolean }) {
  if (state?.error)
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-400">
        {state.error}
      </p>
    );
  if (state?.ok && !hideSuccess)
    return (
      <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
        {state.ok}
      </p>
    );
  return null;
}
