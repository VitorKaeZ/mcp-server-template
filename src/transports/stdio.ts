import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";
import { createToolContext } from "../core/tool-context.js";
import { createServer } from "../server.js";

/**
 * Start the server over stdio — the transport used by local clients such as
 * Claude Desktop and Claude Code. Exactly one server instance is needed.
 */
export async function startStdio(config: Env, logger: Logger): Promise<void> {
  const context = createToolContext(config, logger);
  const server = await createServer(context, logger);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info("MCP server ready (stdio)");
}
