/**
 * Creates an organization with its first administrator, for an installation without public sign-up.
 *
 * Usage: npm run org:create   (asks everything in the terminal, on the database in .env.local)
 *
 * The password is not shown while typing and is never printed.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import { AppError } from "@/features/access";
import { signUpOrganization } from "@/features/organizations/signup";

let hidden = false;
const output = new Writable({
  write(chunk: Buffer, _, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();

async function ask(question: string, secret = false) {
  process.stdout.write(question);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  if (done) throw new AppError("invalid", "Stopped. Nothing was created.");
  return value as string;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new AppError("invalid", "DATABASE_URL is not set in .env.local.");
  console.log(`Database: ${new URL(url).hostname.split(".")[0]}`);
  const pool = new Pool({ connectionString: url.replace("sslmode=require", "sslmode=verify-full"), max: 1 });
  try {
    const input = {
      organization: await ask("Organization name: "),
      name: await ask("Your name: "),
      email: await ask("Work email: "),
      password: await ask("Password (at least 12 characters, not shown): ", true),
    };
    if ((await ask("Password again: ", true)) !== input.password) throw new AppError("invalid", "The passwords are not the same. Nothing was created.");
    await signUpOrganization(drizzle(pool, { schema }), input, "private");
    console.log("Created. Sign in with this email. You are its first administrator.");
  } finally {
    rl.close();
    await pool.end();
  }
}

main().catch((e: unknown) => {
  // Only our own messages: a database error could contain what was typed.
  console.error(e instanceof AppError ? e.message : `Could not create the organization (${e instanceof Error ? e.name : "unknown error"}).`);
  process.exitCode = 1;
});
