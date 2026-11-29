import { afterEach, describe, expect, it, vi } from "vitest";
import { OAuthError } from "@modelcontextprotocol/server";
import { IntrospectionTokenVerifier } from "../src/auth/token-verifier.js";
import { fakeEnv, silentLogger } from "./helpers.js";

const RESOURCE = "https://mcp.example.com/mcp";

function oauthEnv(overrides = {}) {
  return fakeEnv({
    AUTH_MODE: "oauth",
    MCP_PUBLIC_URL: RESOURCE,
    OAUTH_ISSUER_URL: "https://auth.example.com",
    OAUTH_INTROSPECTION_URL: "https://auth.example.com/introspect",
    OAUTH_CLIENT_ID: "resource-server",
    OAUTH_CLIENT_SECRET: "resource-server-secret",
    ...overrides,
  });
}

/** Make introspection answer with the given body. */
function introspectionReturns(body: Record<string, unknown>) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("IntrospectionTokenVerifier", () => {
  it("accepts an active token minted for this resource", async () => {
    introspectionReturns({ active: true, exp: inOneHour(), aud: RESOURCE, scope: "mcp:read" });
    const verifier = new IntrospectionTokenVerifier(oauthEnv(), silentLogger);

    const info = await verifier.verifyAccessToken("token");

    expect(info.scopes).toEqual(["mcp:read"]);
    expect(info.resource?.href).toBe(RESOURCE);
  });

  it("refuses a token minted for another resource", async () => {
    introspectionReturns({ active: true, exp: inOneHour(), aud: "https://other.example.com/mcp" });
    const verifier = new IntrospectionTokenVerifier(oauthEnv(), silentLogger);

    await expect(verifier.verifyAccessToken("token")).rejects.toBeInstanceOf(OAuthError);
  });

  it("refuses a token with no audience by default", async () => {
    introspectionReturns({ active: true, exp: inOneHour() });
    const verifier = new IntrospectionTokenVerifier(oauthEnv(), silentLogger);

    await expect(verifier.verifyAccessToken("token")).rejects.toThrow(/audience/i);
  });

  it("accepts a token with no audience only when explicitly allowed", async () => {
    introspectionReturns({ active: true, exp: inOneHour() });
    const verifier = new IntrospectionTokenVerifier(
      oauthEnv({ OAUTH_ALLOW_MISSING_AUDIENCE: true }),
      silentLogger,
    );

    await expect(verifier.verifyAccessToken("token")).resolves.toMatchObject({ token: "token" });
  });

  it("refuses an inactive token", async () => {
    introspectionReturns({ active: false });
    const verifier = new IntrospectionTokenVerifier(oauthEnv(), silentLogger);

    await expect(verifier.verifyAccessToken("token")).rejects.toThrow(/not active/i);
  });
});
