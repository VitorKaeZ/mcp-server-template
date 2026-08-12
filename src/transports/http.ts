import type { Server } from "node:http";
import type { Express, Request, Response } from "express";
import {
  createMcpExpressApp,
  mcpAuthMetadataRouter,
  requireBearerAuth,
  getOAuthProtectedResourceMetadataUrl,
} from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";
import { createToolContext } from "../core/tool-context.js";
import { createServer } from "../server.js";
import { ApiKeyStrategy } from "../auth/api-key.strategy.js";
import { IntrospectionTokenVerifier } from "../auth/token-verifier.js";
import { fetchAuthorizationServerMetadata } from "../auth/oauth-metadata.js";

const MCP_ENDPOINT = "/mcp";

/**
 * Start the server over Streamable HTTP for remote deployments.
 *
 * Stateless by construction: under 2026-07-28 there are no protocol sessions and
 * no `Mcp-Session-Id`, so `createMcpHandler` builds a fresh server per request.
 * The same handler also answers pre-2026 clients (`LEGACY_MODE=stateless`), which
 * is why there is a single endpoint rather than one per protocol era.
 *
 * Inbound auth is either a shared API key or OAuth 2.0 bearer, selected by AUTH_MODE.
 */
export async function startHttp(config: Env, logger: Logger): Promise<void> {
  const context = createToolContext(config, logger);

  const handler = createMcpHandler(() => createServer(context, logger), {
    legacy: config.LEGACY_MODE,
    responseMode: config.RESPONSE_MODE,
    onerror: (error: Error) => logger.warn({ err: error.message }, "mcp handler error"),
  });

  const nodeHandler = toNodeHandler(handler, {
    onerror: (error: Error) => logger.error({ err: error.message }, "node adapter error"),
  });

  const app = createMcpExpressApp({
    host: config.HOST,
    ...(config.ALLOWED_HOSTS ? { allowedHosts: config.ALLOWED_HOSTS } : {}),
    ...(config.ALLOWED_ORIGINS ? { allowedOrigins: config.ALLOWED_ORIGINS } : {}),
  });

  await mountAuth(app, config, logger);

  // createMcpExpressApp installs express.json(), so the request stream is already
  // drained by the time we get here: the parsed body must be handed over explicitly
  // or the adapter waits forever on a stream that will never emit. GET carries no
  // body, and express.json() leaves `{}` behind, so only forward it for POST.
  app.all(MCP_ENDPOINT, (req: Request, res: Response) => {
    void nodeHandler(req, res, req.method === "POST" ? req.body : undefined);
  });

  app.get("/health", (_req: Request, res: Response) => {
    // `ping` was removed in 2026-07-28, so liveness lives outside the protocol.
    res.json({ status: "ok" });
  });

  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(config.PORT, config.HOST, () => resolve(listening));
  });

  const shutdown = () => {
    void handler.close();
    server.close();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  logger.info(
    {
      url: `http://${config.HOST}:${config.PORT}${MCP_ENDPOINT}`,
      auth: config.AUTH_MODE,
      legacy: config.LEGACY_MODE,
    },
    "MCP server ready (http)",
  );
}

/** Mount the configured authentication in front of the MCP endpoint. */
async function mountAuth(app: Express, config: Env, logger: Logger): Promise<void> {
  switch (config.AUTH_MODE) {
    case "none":
      return;

    case "api-key": {
      // Guaranteed by env validation, but assert for safety.
      const strategy = new ApiKeyStrategy(config.MCP_API_KEY!);
      app.use(MCP_ENDPOINT, (req: Request, res: Response, next: (err?: unknown) => void) => {
        const result = strategy.authenticate({ headers: req.headers });
        if (result.authenticated) {
          next();
          return;
        }
        logger.warn({ reason: result.reason }, "rejected unauthenticated request");
        res.status(401).json({
          jsonrpc: "2.0",
          error: { code: -32001, message: `Unauthorized: ${result.reason ?? "denied"}` },
          id: null,
        });
      });
      return;
    }

    case "oauth": {
      const resourceServerUrl = new URL(config.MCP_PUBLIC_URL!);
      const oauthMetadata = await fetchAuthorizationServerMetadata(config, logger);

      // RFC 9728 protected-resource metadata, mounted at the root so the
      // /.well-known path resolves. This is what lets a client discover the AS.
      app.use(
        mcpAuthMetadataRouter({
          oauthMetadata,
          resourceServerUrl,
          ...(config.OAUTH_REQUIRED_SCOPES
            ? { scopesSupported: config.OAUTH_REQUIRED_SCOPES }
            : {}),
          ...(config.OAUTH_RESOURCE_NAME ? { resourceName: config.OAUTH_RESOURCE_NAME } : {}),
        }),
      );

      app.use(
        MCP_ENDPOINT,
        requireBearerAuth({
          verifier: new IntrospectionTokenVerifier(config, logger),
          ...(config.OAUTH_REQUIRED_SCOPES ? { requiredScopes: config.OAUTH_REQUIRED_SCOPES } : {}),
          resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceServerUrl),
        }),
      );

      logger.info({ issuer: config.OAUTH_ISSUER_URL }, "oauth resource server enabled");
      return;
    }
  }
}
