import { serveStdio } from "@modelcontextprotocol/server/stdio";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";
import { createToolContext } from "../core/tool-context.js";
import { createServer } from "../server.js";

/**
 * Start the server over stdio for local clients (Claude Desktop, editors).
 *
 * `serveStdio` — not `server.connect(new StdioServerTransport())` — is what makes
 * this a 2026-07-28 server: it owns the protocol-era negotiation, answers the
 * `server/discover` probe, and stamps `resultType` plus the `_meta` envelope.
 * Connecting a transport by hand serves the 2025 wire only.
 *
 * The factory runs once per connection, plus once more for a throwaway discover
 * probe instance, so it must stay cheap and side-effect free.
 */
export async function startStdio(config: Env, logger: Logger): Promise<void> {
  const context = createToolContext(config, logger);

  const handle = serveStdio(() => createServer(context, logger), {
    // "serve" also answers pre-2026 clients; "reject" refuses them.
    legacy: config.LEGACY_MODE === "reject" ? "reject" : "serve",
    onerror: (error: Error) => logger.error({ err: error.message }, "stdio transport error"),
  });

  const shutdown = () => {
    void handle.close();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  logger.info({ legacy: config.LEGACY_MODE }, "MCP server ready (stdio)");
}
