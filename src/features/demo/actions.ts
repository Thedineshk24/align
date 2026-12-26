"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { AppError } from "@/features/access";
import { str } from "@/lib/action";
import { auth } from "@/lib/auth";
import { demoMode, visitorAddress } from "@/lib/public-mode";
import { getActor, requireActor } from "@/lib/session";
import { demoPerson, newDemo } from "./service";

/** Makes a copy and signs the visitor in to it as Bo. The session comes last, so a failure leaves them where they were. */
async function openNewDemo(): Promise<never> {
  const h = await headers();
  let to = "/inbox";
  try {
    const made = await newDemo(db, visitorAddress(h));
    if ("full" in made) to = `/demo/${made.full}`;
    else await auth.api.startSession({ body: { userId: made.people[0].id }, headers: h });
  } catch (e) {
    console.error("[demo] could not start", e instanceof Error ? e.name : typeof e);
    to = "/demo/failed";
  }
  revalidatePath("/", "layout");
  redirect(to);
}

export async function startDemoAction() {
  if (!demoMode()) redirect("/login");
  if (await getActor()) redirect("/inbox"); // they are in a demo, or in their own organization, already
  await openNewDemo();
}

export async function startOverAction() {
  const actor = await requireActor();
  if (!demoMode() || actor.orgKind !== "demo") redirect("/inbox");
  await openNewDemo();
}

export async function switchPersonAction(fd: FormData) {
  const actor = await requireActor();
  let to = "/inbox";
  try {
    const person = await demoPerson(db, actor, str(fd, "userId"));
    await auth.api.startSession({ body: { userId: person.id }, headers: await headers() });
    if (person.roles.every((r) => r === "admin")) to = "/settings/members";
  } catch (e) {
    if (!(e instanceof AppError)) throw e; // removed in another tab: the inbox shows who is left
  }
  revalidatePath("/", "layout");
  redirect(to);
}
