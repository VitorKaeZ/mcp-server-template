#!/usr/bin/env node
import { loadEnv, warnAboutRiskyConfig } from "./config/env.js";
import { createLogger } from "./core/logger.js";
import { startStdio } from "./transports/stdio.js";
import { startHttp } from "./transports/http.js";
import { toErrorMessage } from "./utils/errors.js";

/**
 * Composition root: load config, build the logger, then start the configured
 * transport. This is the only place that wires the concrete pieces together.
 */
async function main(): Promise<void> {
  const config = loadEnv();
  const logger = createLogger(config);

  logger.info({ transport: config.TRANSPORT, auth: config.AUTH_MODE }, "starting mcp-template");
  warnAboutRiskyConfig(config, (message) => logger.warn(message));

  if (config.TRANSPORT === "http") {
    await startHttp(config, logger);
  } else {
    await startStdio(config, logger);
  }
}

main().catch((error) => {
  // Logger may not exist yet if config failed — fall back to stderr.
  process.stderr.write(`Fatal: ${toErrorMessage(error)}\n`);
  process.exit(1);
});
