import pino, { type Logger } from "pino";
import type { Env } from "../config/env.js";

export type { Logger };

/**
 * Build the application logger.
 *
 * IMPORTANT: with the stdio transport, stdout is reserved for the MCP protocol
 * stream. Anything written there that isn't valid JSON-RPC corrupts the
 * session. We therefore send all logs to stderr (fd 2).
 */
export function createLogger(env: Env): Logger {
  const isDev = process.env.NODE_ENV !== "production";

  return pino(
    {
      level: env.LOG_LEVEL,
      // Pretty output in dev, structured JSON in production.
      ...(isDev
        ? {
            transport: {
              target: "pino-pretty",
              options: { destination: 2, colorize: true, translateTime: "SYS:HH:MM:ss" },
            },
          }
        : {}),
    },
    // In production (no transport), write straight to stderr.
    isDev ? undefined : pino.destination(2),
  );
}
