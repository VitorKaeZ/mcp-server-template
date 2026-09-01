import { describe, expect, it } from "vitest";
import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server";
import { BearerTokenStrategy } from "../src/auth/bearer.strategy.js";

const RESOURCE = new URL("https://mcp.example.com/mcp");

function validAuthInfo(overrides: Partial<AuthInfo> = {}): AuthInfo {
  return {
    token: "good-token",
    clientId: "client-1",
    scopes: ["mcp.read"],
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    resource: RESOURCE,
    ...overrides,
  };
}

/** Stub verifier: the real one calls an authorization server. */
function verifierFor(result: AuthInfo | Error) {
  return {
    verifyAccessToken: async (): Promise<AuthInfo> => {
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

describe("BearerTokenStrategy", () => {
  it("accepts a valid token and returns the caller identity", async () => {
    const strategy = new BearerTokenStrategy({ verifier: verifierFor(validAuthInfo()) });
    const result = await strategy.authenticate({ headers: { authorization: "Bearer good-token" } });

    expect(result.authenticated).toBe(true);
    expect(result.authInfo?.clientId).toBe("client-1");
  });

  it("rejects a request with no credentials", async () => {
    const strategy = new BearerTokenStrategy({ verifier: verifierFor(validAuthInfo()) });
    const result = await strategy.authenticate({ headers: {} });

    expect(result).toEqual({ authenticated: false, reason: "missing credentials" });
  });

  it("reports the OAuth error code when the token is invalid", async () => {
    const strategy = new BearerTokenStrategy({
      verifier: verifierFor(new OAuthError(OAuthErrorCode.InvalidToken, "nope")),
    });
    const result = await strategy.authenticate({ headers: { authorization: "Bearer bad" } });

    expect(result.authenticated).toBe(false);
    expect(result.reason).toBe(OAuthErrorCode.InvalidToken);
  });

  it("rejects a token with no expiry", async () => {
    const noExpiry = validAuthInfo();
    delete (noExpiry as { expiresAt?: number }).expiresAt;

    const strategy = new BearerTokenStrategy({ verifier: verifierFor(noExpiry) });
    const result = await strategy.authenticate({ headers: { authorization: "Bearer good-token" } });

    expect(result.authenticated).toBe(false);
  });

  it("rejects a token missing a required scope", async () => {
    const strategy = new BearerTokenStrategy({
      verifier: verifierFor(validAuthInfo({ scopes: ["mcp.read"] })),
      requiredScopes: ["mcp.write"],
    });
    const result = await strategy.authenticate({ headers: { authorization: "Bearer good-token" } });

    expect(result.authenticated).toBe(false);
  });
});
