import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-2 p-6">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">It does not exist, or you are not a member of its project.</p>
      <Link href="/inbox" className="text-sm underline">
        Back to inbox
      </Link>
    </div>
  );
}
