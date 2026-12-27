import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poolConfig } from "./connection";
import { createDb } from ".";

const names = ["DATABASE_URL", "AMPLIFY_BACKEND_BRANCH_ARN", "AMPLIFY_BACKEND_URL", "AMPLIFY_DATABASE_HOST", "AMPLIFY_DATABASE_PORT", "AMPLIFY_DATABASE_NAME"];
beforeEach(() => names.forEach((n) => vi.stubEnv(n, undefined)));
afterEach(() => vi.unstubAllEnvs());

const onAmplify = () => {
  vi.stubEnv("AMPLIFY_BACKEND_BRANCH_ARN", "arn:aws:amplifygen3:us-east-2:123456789012:app/align/environment/preview/branch/source-upload");
  vi.stubEnv("AMPLIFY_DATABASE_HOST", "relay.example.com");
  vi.stubEnv("AMPLIFY_DATABASE_PORT", "5432");
  vi.stubEnv("AMPLIFY_DATABASE_NAME", "app");
};

describe("database connection", () => {
  it("uses the address it is given, and checks the server's certificate", () => {
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@db.example.com/x?sslmode=require");
    expect(poolConfig()).toMatchObject({ connectionString: "postgresql://u:p@db.example.com/x?sslmode=verify-full", max: 5 });
  });

  it("uses Amplify's own database when no address is given", () => {
    onAmplify();
    const config = poolConfig();
    expect(config).toMatchObject({ host: "relay.example.com", port: 5432, database: "app", user: "amplify_admin", ssl: { rejectUnauthorized: true } });
    // A password that is asked for at each new connection: Amplify's expire within the hour.
    expect(config.password).toBeTypeOf("function");
    expect(config.connectionString).toBeUndefined();
  });

  it("prefers an address the owner set over Amplify's database", () => {
    onAmplify();
    vi.stubEnv("DATABASE_URL", "postgresql://u:p@db.example.com/x");
    expect(poolConfig().connectionString).toContain("db.example.com");
  });

  it("can be created without any database, as while building", () => {
    expect(() => createDb(poolConfig())).not.toThrow();
  });

  it("survives losing a connection nobody is using", async () => {
    const { pool } = createDb(poolConfig());
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Without a listener this event ends the whole process.
    expect(() => pool.emit("error", new Error("terminated"), undefined as never)).not.toThrow();
    await pool.end();
  });
});
