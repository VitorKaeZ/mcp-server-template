import { randomUUID } from "node:crypto";
import express, { type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";
import { createToolContext } from "../core/tool-context.js";
import { createServer } from "../server.js";
import { ApiKeyStrategy } from "../auth/api-key.strategy.js";
import type { AuthStrategy } from "../auth/auth-strategy.js";

const MCP_ENDPOINT = "/mcp";

/**
 * Start the server over Streamable HTTP for remote deployments.
 *
 * Sessions are tracked by `mcp-session-id`: an `initialize` request spins up a
 * new transport + server pair, subsequent requests reuse it, and DELETE/close
 * tears it down. Inbound auth is enforced by a pluggable {@link AuthStrategy}.
 */
export async function startHttp(config: Env, logger: Logger): Promise<void> {
  const app = express();
  app.use(express.json());

  const auth = buildAuthStrategy(config);
  app.use(MCP_ENDPOINT, authMiddleware(config, auth, logger));

  // Active sessions, keyed by session id.
  const transports = new Map<string, StreamableHTTPServerTransport>();

  app.post(MCP_ENDPOINT, async (req: Request, res: Response) => {
    const sessionId = req.header("mcp-session-id");
    let transport = sessionId ? transports.get(sessionId) : undefined;

    if (!transport) {
      if (sessionId || !isInitializeRequest(req.body)) {
        res
          .status(400)
          .json(jsonRpcError(-32000, "Bad Request: no valid session for this request"));
        return;
      }

      // New session: build a dedicated transport + server.
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          transports.set(id, transport!);
          logger.info({ sessionId: id }, "session initialized");
        },
      });

      transport.onclose = () => {
        if (transport!.sessionId) {
          transports.delete(transport!.sessionId);
          logger.info({ sessionId: transport!.sessionId }, "session closed");
        }
      };

      const context = createToolContext(config, logger);
      const server = await createServer(context, logger);
      await server.connect(transport);
    }

    await transport.handleRequest(req, res, req.body);
  });

  // GET (server->client SSE) and DELETE (session teardown) share a handler.
  const handleSessionRequest = async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.header("mcp-session-id");
    const transport = sessionId ? transports.get(sessionId) : undefined;
    if (!transport) {
      res.status(400).send("Invalid or missing session id");
      return;
    }
    await transport.handleRequest(req, res);
  };

  app.get(MCP_ENDPOINT, handleSessionRequest);
  app.delete(MCP_ENDPOINT, handleSessionRequest);

  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  await new Promise<void>((resolve) => {
    app.listen(config.PORT, config.HOST, () => resolve());
  });

  logger.info(
    { url: `http://${config.HOST}:${config.PORT}${MCP_ENDPOINT}`, auth: config.REQUIRE_AUTH },
    "MCP server ready (http)",
  );
}

function buildAuthStrategy(config: Env): AuthStrategy | undefined {
  if (!config.REQUIRE_AUTH) return undefined;
  // Guaranteed by env validation, but assert for safety.
  return new ApiKeyStrategy(config.MCP_API_KEY!);
}

function authMiddleware(config: Env, strategy: AuthStrategy | undefined, logger: Logger) {
  return (req: Request, res: Response, next: express.NextFunction): void => {
    if (!config.REQUIRE_AUTH || !strategy) {
      next();
      return;
    }
    const result = strategy.authenticate({ headers: req.headers });
    if (result.authenticated) {
      next();
      return;
    }
    logger.warn({ reason: result.reason }, "rejected unauthenticated request");
    res.status(401).json(jsonRpcError(-32001, `Unauthorized: ${result.reason ?? "denied"}`));
  };
}

function jsonRpcError(code: number, message: string) {
  return { jsonrpc: "2.0" as const, error: { code, message }, id: null };
}
