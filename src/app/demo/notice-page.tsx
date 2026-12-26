/** Pages of their own, so they also work without JavaScript. */
export function DemoNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-sm space-y-3">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{children}</p>
        {/* A full page load: leads to their demo if they have one, otherwise to the landing page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="text-sm underline underline-offset-2">
          Go back
        </a>
      </div>
    </main>
  );
}
