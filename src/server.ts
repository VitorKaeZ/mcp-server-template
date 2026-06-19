import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Logger } from "./core/logger.js";
import type { ToolContext } from "./core/tool-context.js";
import { registerTools } from "./core/tool-registry.js";

/** Server identity advertised to clients. Bump on releases. */
export const SERVER_INFO = {
  name: "mcp-template",
  version: "0.1.0",
} as const;

/**
 * Build a fully-configured MCP server with all tools registered.
 *
 * Exposed as a factory because the HTTP transport needs a fresh server per
 * session while stdio needs exactly one. Both paths share this single assembly
 * point, so capabilities stay consistent across transports.
 */
export async function createServer(context: ToolContext, logger: Logger): Promise<McpServer> {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {} },
  });

  await registerTools(server, context, logger);
  return server;
}
