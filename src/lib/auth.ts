import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { clearSignInAttempts, countSignInAttempt } from "./sign-in-limit";

/** Password sign-in is opt-in (QA without SSO). Accounts are still created only by an admin. */
export const passwordLoginEnabled = process.env.AUTH_PASSWORD_LOGIN === "true";

export const microsoftConfigured = Boolean(
  process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET && process.env.MICROSOFT_TENANT_ID,
);

export const auth = betterAuth({
  appName: "Align",
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      rateLimit: schema.rateLimit,
    },
  }),
  // No public registration on any path: users are created by an administrator
  // (Settings → Members) and SSO only signs in existing users.
  emailAndPassword: { enabled: passwordLoginEnabled, disableSignUp: true, minPasswordLength: 12 },
  socialProviders: microsoftConfigured
    ? {
        microsoft: {
          clientId: process.env.MICROSOFT_CLIENT_ID!,
          clientSecret: process.env.MICROSOFT_CLIENT_SECRET!,
          // Single company tenant, never "common".
          tenantId: process.env.MICROSOFT_TENANT_ID!,
          disableSignUp: true,
        },
      }
    : {},
  account: {
    // First SSO sign-in links to the admin-created user with the same email.
    accountLinking: { enabled: true, trustedProviders: ["microsoft"] },
  },
  // Names identify who proposed, agreed and acknowledged: only an administrator sets them.
  disabledPaths: ["/update-user"],
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 30,
    // ponytail: 20 per 5 min per IP (~5.8k/day vs 43k); enough for e2e runs, password login is QA-only.
    customRules: { "/sign-in/email": { window: 300, max: 20 } },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email" || typeof ctx.body?.email !== "string") return;
      const wait = await countSignInAttempt(ctx.body.email);
      if (wait) throw new APIError("TOO_MANY_REQUESTS", { message: "Too many sign-in attempts." }, { "X-Retry-After": String(wait) });
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email" && ctx.context.newSession) await clearSignInAttempts(ctx.context.newSession.user.email);
    }),
  },
  advanced: { useSecureCookies: process.env.NODE_ENV === "production" },
  plugins: [nextCookies()],
});
