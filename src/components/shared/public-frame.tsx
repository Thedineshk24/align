import type { ReactNode } from "react";

/** An https address from the settings, or null. Read when the app is built, like the sign-in settings. */
export const publicLink = (name: string) => {
  const url = process.env[name]?.trim();
  return url && URL.canParse(url) && new URL(url).protocol === "https:" ? url : null;
};

/** The header of the pages anyone can open. `home` makes the name lead back to the landing page. */
export function PublicHeader({ home = false, children }: { home?: boolean; children?: ReactNode }) {
  const name = (
    <>
      <span aria-hidden className="grid size-6 place-items-center rounded bg-foreground text-xs text-background">A</span>
      Align
    </>
  );
  return (
    <header className="flex h-16 items-center justify-between">
      {home ? (
        // A full page load: "/" is the landing page only for a visitor who is not signed in.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/" className="flex items-center gap-2 font-semibold">{name}</a>
      ) : (
        <p className="flex items-center gap-2 font-semibold">{name}</p>
      )}
      {children}
    </header>
  );
}

export function PublicFooter({ children }: { children?: ReactNode }) {
  const code = publicLink("SOURCE_CODE_URL");
  return (
    <footer className="space-y-4 border-t py-8">
      {children}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>Made for the AWS Amplify your Ideas Competition</span>
        {code && (
          <a href={code} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
            Source code<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </p>
    </footer>
  );
}
