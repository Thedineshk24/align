import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { account, type OrgKind, user, userRole } from "@/db/schema";
import { fail, pgCode } from "@/features/access";
import { audit } from "@/features/events";
import { countUse, DAY, HOUR, requireRoom, visitorLimits } from "@/features/limits";
import { nameSchema, parseInput } from "@/features/validate";
import { signupOpen } from "@/lib/public-mode";
import { createOrganization, orgNameSchema } from "./service";

const signUpSchema = z.object({
  organization: orgNameSchema,
  name: nameSchema("Enter your name."),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.").max(254)),
  password: z.string().min(12, "Use at least 12 characters for the password.").max(128, "Use at most 128 characters for the password."),
});
export type SignUp = z.input<typeof signUpSchema>;

const taken = () => fail("conflict", "An account with this email already exists. Sign in instead.");

/**
 * A new organization with its first person, who can do nothing but administer it until they take more roles.
 * Nobody has proven an address typed on the public page: unverified, it can never be linked to a Microsoft sign-in.
 */
export async function signUpOrganization(db: DB, input: SignUp, kind: Exclude<OrgKind, "demo">): Promise<{ userId: string }> {
  const data = parseInput(signUpSchema, input);
  const password = await hashPassword(data.password);
  const userId = randomUUID();
  try {
    await db.transaction(async (tx) => {
      const org = await createOrganization(tx, { name: data.organization, kind });
      await tx.insert(user).values({ id: userId, orgId: org.id, name: data.name, email: data.email, emailVerified: kind === "private" });
      await tx.insert(userRole).values({ userId, role: "admin" });
      await tx.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password });
      await audit(tx, { projectId: null, actorId: userId, entityType: "organization", entityId: org.id, action: "created", data: { name: org.name } });
    });
  } catch (e) {
    if (pgCode(e) === "23505") return taken();
    throw e;
  }
  return { userId };
}

/** Sign-up from the public page. Tries are counted apart from new organizations, so guessing addresses cannot use those up. */
export async function signUpVisitor(db: DB, input: SignUp, address: string | null) {
  if (!signupOpen()) return fail("forbidden", "Creating an organization is not available here.");
  const { email } = parseInput(signUpSchema, input);
  await requireRoom(db);
  // A short window: attempts that fail close sign-up for everyone else for minutes, not for the day.
  await countUse(db, [
    { key: "signup:tries", max: 100, windowMs: HOUR / 6, message: "Many people are signing up right now. Try again in ten minutes." },
    ...visitorLimits("signup:tries", address, 20, 60, "Too many attempts. Try again in an hour."),
  ]);
  const [known] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  if (known) return taken();
  await countUse(db, [
    { key: "signup:all", max: 50, windowMs: DAY, message: "No more new organizations today. Try again tomorrow." },
    { key: "signup:hour", max: 15, windowMs: HOUR, message: "No more new organizations right now. Try again in an hour." },
    ...visitorLimits("signup", address, 3, 10, "Several organizations were created from your network. Try again in an hour."),
  ]);
  return signUpOrganization(db, input, "signup");
}
