"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { markRead } from "@/features/notifications/service";
import { act, type ActionState, str } from "@/lib/action";
import { auth } from "@/lib/auth";
import { demoMode } from "@/lib/public-mode";

export async function markReadAction(_: ActionState, fd: FormData) {
  const id = str(fd, "notificationId");
  return act((db, actor) => markRead(db, actor, id || undefined));
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect(demoMode() ? "/" : "/login");
}
