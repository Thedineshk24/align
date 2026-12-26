import { Suspense } from "react";
import { Sidebar } from "./sidebar";

export default function WorkspaceLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <aside className="shrink-0 border-b bg-sidebar md:w-56 md:border-r md:border-b-0">
        <Suspense fallback={<div className="h-12" />}>
          <Sidebar />
        </Suspense>
      </aside>
      <main id="main" className="relative min-w-0 flex-1 overflow-y-auto wrap-break-word">
        {children}
      </main>
    </div>
  );
}
