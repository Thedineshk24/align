import { Bell, FileCheck2, FolderKanban, GitPullRequestArrow, ListChecks, LogOut, Scale, Settings2, TrendingUp, Users } from "lucide-react";
import { isAdmin } from "@/features/access";
import { signOutAction } from "@/features/notifications/actions";
import { unreadCount } from "@/features/notifications/queries";
import { requireActor } from "@/lib/session";
import { NavLink } from "./nav-link";

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex md:block md:space-y-0.5">
      <p className="hidden px-2 pt-3 pb-1 md:block text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</p>
      {children}
    </div>
  );
}

export async function Sidebar() {
  const actor = await requireActor();
  const unread = await unreadCount(actor);
  return (
    <div className="flex items-center md:h-full md:flex-col md:items-stretch">
      <div className="flex h-12 shrink-0 items-center gap-2 px-4 font-semibold">
        <span aria-hidden className="grid size-6 place-items-center rounded bg-foreground text-xs text-background">A</span>
        Align
      </div>
      <nav aria-label="Main" className="flex min-w-0 flex-1 overflow-x-auto px-2 md:block md:overflow-x-visible md:overflow-y-auto">
        <Group label="Workspace">
          <NavLink href="/inbox">
            <Bell className="size-4" aria-hidden />
            <span className="flex-1">Inbox</span>
            {unread > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 text-xs font-semibold text-white" aria-label={`${unread} unread`}>
                {unread}
              </span>
            )}
          </NavLink>
          <NavLink href="/projects">
            <FolderKanban className="size-4" aria-hidden /> Projects
          </NavLink>
          <NavLink href="/requirements">
            <ListChecks className="size-4" aria-hidden /> All requirements
          </NavLink>
          <NavLink href="/changes">
            <GitPullRequestArrow className="size-4" aria-hidden /> Change requests
          </NavLink>
          <NavLink href="/decisions">
            <Scale className="size-4" aria-hidden /> Decision log
          </NavLink>
        </Group>
        <Group label="Insights">
          <NavLink href="/metrics">
            <TrendingUp className="size-4" aria-hidden /> Rework metrics
          </NavLink>
        </Group>
        {isAdmin(actor) && (
          <Group label="Settings">
            <NavLink href="/settings/members">
              <Users className="size-4" aria-hidden /> Members
            </NavLink>
            <NavLink href="/settings/integrations">
              <Settings2 className="size-4" aria-hidden /> Integrations
            </NavLink>
          </Group>
        )}
      </nav>
      <div className="shrink-0 border-l p-2 md:border-t md:border-l-0">
        <div className="flex items-center gap-2 px-2 py-1">
          <FileCheck2 className="hidden size-4 text-muted-foreground md:block" aria-hidden />
          <div className="hidden min-w-0 flex-1 md:block">
            <p className="truncate text-sm font-medium">{actor.name}</p>
            <p className="truncate text-xs text-muted-foreground">{actor.roles.join(", ") || "no roles"}</p>
          </div>
          <form action={signOutAction}>
            <button type="submit" className="rounded p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" aria-hidden />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
