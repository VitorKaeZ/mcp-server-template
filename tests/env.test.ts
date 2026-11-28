import { describe, expect, it } from "vitest";
import { loadEnv, warnAboutRiskyConfig } from "../src/config/env.js";
import { fakeEnv } from "./helpers.js";

describe("loadEnv", () => {
  it("applies defaults for an empty environment", () => {
    const env = loadEnv({});

    expect(env.TRANSPORT).toBe("stdio");
    expect(env.PORT).toBe(3000);
    expect(env.AUTH_MODE).toBe("none");
    expect(env.LEGACY_MODE).toBe("stateless");
    expect(env.MCP_APPS_ENABLED).toBe(true);
  });

  it("coerces PORT from a string", () => {
    expect(loadEnv({ PORT: "8080" }).PORT).toBe(8080);
  });

  it("accepts REQUIRE_AUTH as a string or a boolean", () => {
    expect(loadEnv({ REQUIRE_AUTH: "false" }).REQUIRE_AUTH).toBe(false);
    expect(loadEnv({ REQUIRE_AUTH: "true", MCP_API_KEY: "k" }).REQUIRE_AUTH).toBe(true);
    // The default survives the transform rather than running through it.
    expect(loadEnv({}).REQUIRE_AUTH).toBe(false);
  });

  it("derives AUTH_MODE from the legacy REQUIRE_AUTH switch", () => {
    expect(loadEnv({ REQUIRE_AUTH: "true", MCP_API_KEY: "k" }).AUTH_MODE).toBe("api-key");
    expect(loadEnv({}).AUTH_MODE).toBe("none");
  });

  it("lets an explicit AUTH_MODE win over REQUIRE_AUTH", () => {
    expect(loadEnv({ AUTH_MODE: "none", REQUIRE_AUTH: "true" }).AUTH_MODE).toBe("none");
  });

  it("rejects api-key mode without a key", () => {
    expect(() => loadEnv({ REQUIRE_AUTH: "true" })).toThrow(/MCP_API_KEY is not set/);
  });

  it("rejects oauth mode without the required endpoints", () => {
    expect(() => loadEnv({ AUTH_MODE: "oauth" })).toThrow(
      /requires OAUTH_ISSUER_URL, OAUTH_INTROSPECTION_URL, MCP_PUBLIC_URL/,
    );
  });

  it("accepts a complete oauth configuration", () => {
    const env = loadEnv({
      AUTH_MODE: "oauth",
      OAUTH_ISSUER_URL: "https://issuer.example.com",
      OAUTH_INTROSPECTION_URL: "https://issuer.example.com/introspect",
      MCP_PUBLIC_URL: "https://mcp.example.com/mcp",
      OAUTH_REQUIRED_SCOPES: "mcp.read, mcp.write",
    });

    expect(env.AUTH_MODE).toBe("oauth");
    expect(env.OAUTH_REQUIRED_SCOPES).toEqual(["mcp.read", "mcp.write"]);
  });

  it("rejects plain-http OAuth URLs outside loopback", () => {
    expect(() =>
      loadEnv({
        AUTH_MODE: "oauth",
        OAUTH_ISSUER_URL: "http://issuer.example.com",
        OAUTH_INTROSPECTION_URL: "https://issuer.example.com/introspect",
        MCP_PUBLIC_URL: "https://mcp.example.com/mcp",
      }),
    ).toThrow(/OAUTH_ISSUER_URL must use https/);

    expect(() =>
      loadEnv({
        AUTH_MODE: "oauth",
        OAUTH_ISSUER_URL: "https://issuer.example.com",
        OAUTH_INTROSPECTION_URL: "https://issuer.example.com/introspect",
        MCP_PUBLIC_URL: "http://mcp.example.com/mcp",
      }),
    ).toThrow(/MCP_PUBLIC_URL must use https/);
  });

  it("allows plain-http OAuth URLs on loopback for local development", () => {
    const env = loadEnv({
      AUTH_MODE: "oauth",
      OAUTH_ISSUER_URL: "http://localhost:8080/realms/dev",
      OAUTH_INTROSPECTION_URL: "http://127.0.0.1:8080/introspect",
      MCP_PUBLIC_URL: "http://[::1]:3000/mcp",
    });

    expect(env.AUTH_MODE).toBe("oauth");
  });

  it("keeps the missing-audience escape hatch off by default", () => {
    expect(loadEnv({}).OAUTH_ALLOW_MISSING_AUDIENCE).toBe(false);
  });

  it("rejects malformed URLs", () => {
    expect(() => loadEnv({ EXTERNAL_API_BASE_URL: "not-a-url" })).toThrow(/Invalid environment/);
  });

  it("rejects a request state secret that is too short", () => {
    expect(() => loadEnv({ REQUEST_STATE_SECRET: "short" })).toThrow(/Invalid environment/);
  });
});

describe("warnAboutRiskyConfig", () => {
  it("warns when an unauthenticated HTTP server is not bound to localhost", () => {
    const warnings: string[] = [];
    warnAboutRiskyConfig(fakeEnv({ TRANSPORT: "http", AUTH_MODE: "none", HOST: "0.0.0.0" }), (m) =>
      warnings.push(m),
    );

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/without authentication/);
  });

  it("warns when tokens without an audience are accepted", () => {
    const warnings: string[] = [];
    warnAboutRiskyConfig(
      fakeEnv({ TRANSPORT: "http", AUTH_MODE: "oauth", OAUTH_ALLOW_MISSING_AUDIENCE: true }),
      (m) => warnings.push(m),
    );

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/audience/);
  });

  it("stays quiet for a localhost bind", () => {
    const warnings: string[] = [];
    warnAboutRiskyConfig(
      fakeEnv({ TRANSPORT: "http", AUTH_MODE: "none", HOST: "127.0.0.1" }),
      (m) => warnings.push(m),
    );

    expect(warnings).toHaveLength(0);
  });
});
