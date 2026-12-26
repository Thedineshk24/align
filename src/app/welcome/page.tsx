import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/shared/action-form";
import { ChangedParts } from "@/components/shared/diff-view";
import { Pill } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { changedParts, diffSnapshots, type Snapshot } from "@/features/change-requests/diff";
import { startDemoAction } from "@/features/demo/actions";
import { signupOpen } from "@/lib/public-mode";
import { cn } from "@/lib/utils";
import { Video } from "./video";

const SUMMARY = "Align keeps one agreed version of every requirement, shows exactly what changed, and records who has read it.";

export const metadata: Metadata = {
  title: { absolute: "Align: one agreed version of every requirement" },
  description: SUMMARY,
  robots: { index: true, follow: true },
};

/** The same rule as REQ-1 in the demo, compared by the app's own code, so what is shown here stays true. */
const agreed: Snapshot = {
  title: "Workshop refunds",
  businessRule: "Attendees get a full refund up to 7 days before the workshop.",
  notes: "",
  acceptanceCriteria: [],
  designRefs: [],
};
const changed: Snapshot = { ...agreed, businessRule: "Attendees get a full refund up to 14 days before the workshop." };

const STEPS = [
  { name: "Agree", text: "Write down the rule and agree on it. That version is saved, and nobody can quietly edit it." },
  { name: "Change", text: "Anyone in the project can propose a change. The teams it touches say what it costs before the owner decides." },
  { name: "Confirm", text: "Everyone affected sees the old and the new words, and confirms they have read them. Align keeps the record." },
];

/** Read when the app is built, like the sign-in settings. */
const link = (name: string) => {
  const url = process.env[name]?.trim();
  return url && URL.canParse(url) && new URL(url).protocol === "https:" ? url : null;
};
const youtubeId = (url: string) => url.match(/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([\w-]{11})(?:[&?#]|$)/)?.[1] ?? null;

function TryDemo() {
  return (
    <form action={startDemoAction} className="flex flex-wrap items-center gap-3">
      <SubmitButton size="lg" busy="Opening the demo…" className="px-4">
        Try the demo
      </SubmitButton>
      <span className="text-sm text-muted-foreground">No account needed</span>
    </form>
  );
}

export default function WelcomePage() {
  const video = link("DEMO_VIDEO_URL");
  const code = link("SOURCE_CODE_URL");
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6">
      <header className="flex h-16 items-center justify-between">
        <p className="flex items-center gap-2 font-semibold">
          <span aria-hidden className="grid size-6 place-items-center rounded bg-foreground text-xs text-background">A</span>
          Align
        </p>
        <Link href="/login" className={cn(buttonVariants({ variant: "outline" }))}>
          Sign in
        </Link>
      </header>

      <main id="main" className="flex-1 space-y-20 pt-12 pb-20 sm:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">You built what was agreed. Then it changed, and nobody told you.</h1>
            <p className="max-w-prose text-base text-pretty text-muted-foreground">{SUMMARY}</p>
            <div className="space-y-4">
              <TryDemo />
              {signupOpen() && (
                <Link href="/signup" className={cn(buttonVariants({ variant: "outline", size: "lg", className: "px-4" }))}>
                  Create an organization
                </Link>
              )}
            </div>
          </div>

          <section aria-labelledby="example" className="min-w-0 space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="example" className="font-medium">REQ-1 v2: Workshop refunds</h2>
              <Pill tone="green">Accepted</Pill>
            </div>
            <ChangedParts parts={changedParts(diffSnapshots(agreed, changed))} />
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              Read and confirmed by
              {["Bo", "Quinn"].map((name) => (
                <Pill key={name} tone="green">
                  <Check className="size-3" aria-hidden /> {name}
                </Pill>
              ))}
            </p>
            <p className="text-xs text-muted-foreground">Sample from the demo.</p>
          </section>
        </div>

        <section aria-labelledby="how" className="space-y-6">
          <h2 id="how" className="text-xl font-semibold tracking-tight">How it works</h2>
          <ol className="grid gap-6 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.name} className="space-y-1 border-t pt-4">
                <h3 className="font-medium">
                  <span aria-hidden className="mr-2 text-muted-foreground tabular-nums">{i + 1}</span>
                  {s.name}
                </h3>
                <p className="text-sm text-pretty text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {video && (
          <section aria-labelledby="video" className="mx-auto max-w-3xl space-y-4">
            <h2 id="video" className="text-xl font-semibold tracking-tight">See it in two minutes</h2>
            <Video url={video} id={youtubeId(video)} />
          </section>
        )}
      </main>

      <footer className="space-y-4 border-t py-8">
        <TryDemo />
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Made for the AWS Amplify your Ideas Competition</span>
          {code && (
            <a href={code} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
              Source code<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </p>
      </footer>
    </div>
  );
}
