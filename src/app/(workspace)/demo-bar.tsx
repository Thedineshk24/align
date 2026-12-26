import { ChevronDown } from "lucide-react";
import { startOverAction, switchPersonAction } from "@/features/demo/actions";
import { demoPeople } from "@/features/demo/service";
import { signOutAction } from "@/features/notifications/actions";
import { db } from "@/db";
import { requireActor } from "@/lib/session";
import { cn } from "@/lib/utils";

const link = "rounded px-1.5 py-1 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-background";

type Person = Awaited<ReturnType<typeof demoPeople>>[number];

function People({ people, className }: { people: Person[]; className?: string }) {
  return (
    <form action={switchPersonAction} className={cn("flex flex-wrap items-center gap-x-1", className)}>
      {people.map((p) =>
        p.canOpen ? (
          <button key={p.id} type="submit" name="userId" value={p.id} aria-label={`${p.name}, ${p.title}`} title={`Act as ${p.name}, ${p.title}`} className={cn(link, "max-w-40 truncate font-medium")}>
            {p.name}
          </button>
        ) : (
          <span key={p.id} className="px-1.5 py-1 opacity-70">
            {p.name} (no access)
          </span>
        ),
      )}
    </form>
  );
}

/** Only in a demo: who the visitor is acting as, and everyone else they can be. */
export async function DemoBar() {
  const actor = await requireActor();
  if (actor.orgKind !== "demo") return null;
  const people = await demoPeople(db, actor);
  const me = people.find((p) => p.id === actor.id);
  const others = people.filter((p) => p.id !== actor.id);
  return (
    <section aria-label="Demo" className="flex shrink-0 flex-wrap items-center gap-x-3 bg-foreground px-4 py-1 text-xs text-background">
      <p className="min-w-0 py-1 wrap-anywhere">
        <span className="mr-2 font-semibold">Demo</span>
        You are {actor.name}, {me?.title}.
      </p>
      <div className="hidden items-center md:flex">
        <span className="shrink-0">Switch to:</span>
        <People people={others} />
      </div>
      {/* The key closes the list again once the visitor is someone else. */}
      <details key={actor.id} className="group order-last w-full md:hidden">
        <summary className={cn(link, "-ml-1.5 flex w-fit cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden")}>
          Switch person <ChevronDown className="size-3.5 group-open:rotate-180" aria-hidden />
        </summary>
        <People people={others} className="-ml-1.5 pb-1" />
      </details>
      <div className="ml-auto flex shrink-0 items-center">
        <form action={startOverAction}>
          <button type="submit" className={link} title="Get a fresh copy of the sample">
            Start over
          </button>
        </form>
        <form action={signOutAction}>
          <button type="submit" className={link}>
            Leave
          </button>
        </form>
      </div>
    </section>
  );
}
