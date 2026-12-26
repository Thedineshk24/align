import { demoMode } from "@/lib/public-mode";
import { getActor } from "@/lib/session";

/** Home. Visitors without a session never get here: the proxy shows them the landing page, or sign-in. */
export async function GET() {
  // Not redirect(): this answer depends on the session, so no shared cache may keep it.
  const go = (to: string) => new Response(null, { status: 307, headers: { Location: to, "Cache-Control": "private, no-store" } });
  // An old session. Without a demo the inbox sends them on to sign-in, as it always did.
  return go(demoMode() && !(await getActor()) ? "/welcome" : "/inbox");
}
