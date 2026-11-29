import pino from "pino";
import type { Env } from "../src/config/env.js";
import { HttpClient } from "../src/clients/http-client.js";
import type { ToolContext } from "../src/core/tool-context.js";
import { InMemoryTaskStore } from "../src/tasks/task-store.js";
import { TaskRunner } from "../src/tasks/task-runner.js";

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
    OAUTH_ALLOW_MISSING_AUDIENCE: false,
    REQUEST_STATE_SECRET: "test-secret-that-is-at-least-32-chars-long",
    MCP_APPS_ENABLED: true,
    TASKS_ENABLED: false,
    TASK_TTL_MS: 600_000,
    TASK_POLL_INTERVAL_MS: 2_000,
    TASK_MAX_ACTIVE: 100,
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
    taskRunner: new TaskRunner(new InMemoryTaskStore(), {
      ttlMs: config.TASK_TTL_MS,
      pollIntervalMs: config.TASK_POLL_INTERVAL_MS,
      maxActive: config.TASK_MAX_ACTIVE,
    }),
    ...overrides,
  };
}

/** Protocol revision the raw-wire tests speak. */
export const MODERN_PROTOCOL_VERSION = "2026-07-28";

export interface ModernRequestOptions {
  /** Value mirrored into `Mcp-Name` (tool name, prompt name, resource URI or task id). */
  name?: string;
  capabilities?: Record<string, unknown>;
  headers?: Record<string, string>;
  id?: number;
}

/**
 * A raw 2026-07-28 JSON-RPC request with every header the wire requires
 * (`MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`) and the per-request `_meta`
 * envelope, so tests exercise the real header/body validation ladder.
 */
export function modernRequest(
  method: string,
  params: Record<string, unknown> = {},
  options: ModernRequestOptions = {},
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": MODERN_PROTOCOL_VERSION,
    "mcp-method": method,
    ...(options.name ? { "mcp-name": options.name } : {}),
    ...options.headers,
  };

  return new Request("http://test.local/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: options.id ?? 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": options.capabilities ?? {},
          "io.modelcontextprotocol/clientInfo": { name: "raw", version: "0" },
        },
      },
    }),
  });
}
