// Segment-level boundary: unlike a <Suspense> inside the shared layout, this one also covers client navigations.
export default function Loading() {
  return (
    <div className="space-y-3 p-6" aria-busy="true" aria-label="Loading">
      <div className="h-5 w-48 animate-pulse rounded bg-muted" />
      <div className="h-4 w-80 animate-pulse rounded bg-muted" />
      <div className="mt-6 h-40 animate-pulse rounded bg-muted/60" />
    </div>
  );
}
