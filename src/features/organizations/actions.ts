"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { pgCode } from "@/features/access";
import { type ActionState, str } from "@/lib/action";
import { expectedMessage } from "@/lib/action-error";
import { auth } from "@/lib/auth";
import { visitorAddress } from "@/lib/public-mode";
import { signUpVisitor } from "./signup";

export async function signUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const h = await headers();
  try {
    const { userId } = await signUpVisitor(
      db,
      { organization: str(fd, "organization"), name: str(fd, "name"), email: str(fd, "email"), password: str(fd, "password") },
      visitorAddress(h),
    );
    await auth.api.startSession({ body: { userId }, headers: h });
  } catch (e) {
    const expected = expectedMessage(e);
    if (expected) return { error: expected, at: Date.now() };
    console.error("[sign-up] unexpected error", e instanceof Error ? e.name : typeof e, pgCode(e) ?? "");
    return { error: "Something went wrong. Please try again, or sign in if you already created the organization.", at: Date.now() };
  }
  redirect("/projects");
}
