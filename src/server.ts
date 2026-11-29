import { McpServer } from "@modelcontextprotocol/server";
import type { Logger } from "./core/logger.js";
import type { ToolContext } from "./core/tool-context.js";
import { registerTools } from "./core/tool-registry.js";
import { registerAppResources, UI_EXTENSION_ID } from "./apps/register.js";
import { getRequestStateCodec } from "./core/request-state.js";
import { registerTaskHandlers, TASKS_EXTENSION_ID } from "./tasks/register-tasks.js";

/** Server identity advertised to clients. Bump on releases. */
export const SERVER_INFO = {
  name: "mcp-template",
  version: "0.3.0",
} as const;

/**
 * Build a fully-configured MCP server with all tools registered.
 *
 * This is a *factory*, not a singleton: under 2026-07-28 the protocol is stateless,
 * so the HTTP entry builds a fresh instance per request and stdio builds one per
 * connection (plus one throwaway for the `server/discover` probe). Keep it cheap
 * and free of side effects — tool modules are import-cached, so discovery is.
 *
 * Note what is NOT configured here: `server/discover`, the `resultType` field and
 * the `_meta` protocol/serverInfo envelope are stamped by the SDK, but only when
 * the server is served through `createMcpHandler`/`serveStdio`. Calling
 * `server.connect(transport)` directly downgrades everything to the 2025 wire.
 */
export async function createServer(context: ToolContext, logger: Logger): Promise<McpServer> {
  const { config } = context;

  // Extension settings are JSON objects; none of ours defines any yet.
  const extensions: Record<string, Record<string, never>> = {
    ...(config.MCP_APPS_ENABLED ? { [UI_EXTENSION_ID]: {} } : {}),
    ...(config.TASKS_ENABLED ? { [TASKS_EXTENSION_ID]: {} } : {}),
  };

  const server = new McpServer(SERVER_INFO, {
    capabilities: {
      tools: {},
      resources: {},
      ...(Object.keys(extensions).length > 0 ? { extensions } : {}),
    },
    // Freshness hints on cacheable results (2026-07-28). The SDK emits ttlMs and
    // cacheScope on every 2026 list response; these are the values it emits.
    cacheHints: {
      "tools/list": { ttlMs: config.LIST_CACHE_TTL_MS, cacheScope: config.LIST_CACHE_SCOPE },
      "resources/list": { ttlMs: config.LIST_CACHE_TTL_MS, cacheScope: config.LIST_CACHE_SCOPE },
      "server/discover": { ttlMs: config.LIST_CACHE_TTL_MS, cacheScope: config.LIST_CACHE_SCOPE },
    },
    // Verifies the signed `requestState` a paused MRTR call hands back on retry.
    requestState: { verify: getRequestStateCodec(config, logger).verify },
  });

  await registerTools(server, context, logger);

  if (config.MCP_APPS_ENABLED) {
    registerAppResources(server, logger);
  }

  if (config.TASKS_ENABLED) {
    registerTaskHandlers(server, context.taskRunner);
  }

  return server;
}
