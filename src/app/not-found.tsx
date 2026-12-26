import Link from "next/link";

/** For addresses that match no page at all; pages use the one inside the workspace. */
export default function NotFound() {
  return (
    <main id="main" className="space-y-2 p-6">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">There is no page at this address.</p>
      <Link href="/inbox" className="text-sm underline">
        Back to inbox
      </Link>
    </main>
  );
}
