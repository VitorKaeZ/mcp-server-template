import { describe, expect, it } from "vitest";
import { ApiKeyStrategy } from "../src/auth/api-key.strategy.js";

describe("ApiKeyStrategy", () => {
  const strategy = new ApiKeyStrategy("s3cret-key");

  it("accepts a valid x-api-key header", () => {
    expect(strategy.authenticate({ headers: { "x-api-key": "s3cret-key" } })).toEqual({
      authenticated: true,
    });
  });

  it("accepts a valid bearer token", () => {
    expect(strategy.authenticate({ headers: { authorization: "Bearer s3cret-key" } })).toEqual({
      authenticated: true,
    });
  });

  it("rejects a wrong key", () => {
    const result = strategy.authenticate({ headers: { "x-api-key": "nope" } });
    expect(result.authenticated).toBe(false);
    expect(result.reason).toBe("invalid api key");
  });

  it("rejects when credentials are missing", () => {
    const result = strategy.authenticate({ headers: {} });
    expect(result.authenticated).toBe(false);
    expect(result.reason).toBe("missing credentials");
  });
});
