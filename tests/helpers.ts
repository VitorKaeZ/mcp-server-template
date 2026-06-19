import pino from "pino";
import type { Env } from "../src/config/env.js";
import { HttpClient } from "../src/clients/http-client.js";
import type { ToolContext } from "../src/core/tool-context.js";

export const silentLogger = pino({ level: "silent" });

export function fakeEnv(overrides: Partial<Env> = {}): Env {
  return {
    TRANSPORT: "stdio",
    LOG_LEVEL: "silent",
    PORT: 3000,
    HOST: "127.0.0.1",
    REQUIRE_AUTH: false,
    ...overrides,
  } as Env;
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
