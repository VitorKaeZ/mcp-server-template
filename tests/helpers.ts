import pino from "pino";
import type { Env } from "../src/config/env.js";
import { HttpClient } from "../src/clients/http-client.js";
import type { ToolContext } from "../src/core/tool-context.js";

export const silentLogger = pino({ level: "silent" });

/**
 * A fully-populated Env.
 *
 * Every field is spelled out rather than cast, so adding a config knob without
 * updating the tests is a type error instead of a silent `undefined` at runtime.
 */
export function fakeEnv(overrides: Partial<Env> = {}): Env {
  return {
    TRANSPORT: "stdio",
    LOG_LEVEL: "silent",
    LEGACY_MODE: "stateless",
    RESPONSE_MODE: "auto",
    LIST_CACHE_TTL_MS: 0,
    LIST_CACHE_SCOPE: "private",
    PORT: 3000,
    HOST: "127.0.0.1",
    MCP_PUBLIC_URL: undefined,
    ALLOWED_HOSTS: undefined,
    ALLOWED_ORIGINS: undefined,
    AUTH_MODE: "none",
    REQUIRE_AUTH: false,
    MCP_API_KEY: undefined,
    OAUTH_ISSUER_URL: undefined,
    OAUTH_INTROSPECTION_URL: undefined,
    OAUTH_CLIENT_ID: undefined,
    OAUTH_CLIENT_SECRET: undefined,
    OAUTH_REQUIRED_SCOPES: undefined,
    OAUTH_RESOURCE_NAME: undefined,
    REQUEST_STATE_SECRET: "test-secret-that-is-at-least-32-chars-long",
    MCP_APPS_ENABLED: true,
    EXTERNAL_API_BASE_URL: undefined,
    EXTERNAL_API_KEY: undefined,
    ...overrides,
  };
}

export function fakeContext(overrides: Partial<ToolContext> = {}): ToolContext {
  const config = overrides.config ?? fakeEnv();
  return {
    config,
    logger: silentLogger,
    httpClient: new HttpClient({ logger: silentLogger }),
    ...overrides,
  };
}
