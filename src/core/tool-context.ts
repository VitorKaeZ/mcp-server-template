import type { Env } from "../config/env.js";
import type { Logger } from "./logger.js";
import { HttpClient } from "../clients/http-client.js";
import { InMemoryTaskStore } from "../tasks/task-store.js";
import { TaskRunner } from "../tasks/task-runner.js";

/**
 * Dependencies handed to every tool handler.
 *
 * This is the seam that keeps tools testable and decoupled: a tool never reads
 * `process.env`, constructs a logger, or news up an HTTP client. It receives
 * everything it needs through this context (Dependency Inversion). In tests you
 * pass a fake context; in production the real one is built once at startup.
 */
export interface ToolContext {
  readonly config: Env;
  readonly logger: Logger;
  readonly httpClient: HttpClient;
  /**
   * Shared by every per-request server instance: tasks must outlive the request
   * that created them. Unused unless TASKS_ENABLED.
   */
  readonly taskRunner: TaskRunner;
}

/** Build the production context from validated config + logger. */
export function createToolContext(config: Env, logger: Logger): ToolContext {
  return {
    config,
    logger,
    httpClient: new HttpClient({
      baseUrl: config.EXTERNAL_API_BASE_URL,
      apiKey: config.EXTERNAL_API_KEY,
      logger,
    }),
    taskRunner: new TaskRunner(new InMemoryTaskStore(), {
      ttlMs: config.TASK_TTL_MS,
      pollIntervalMs: config.TASK_POLL_INTERVAL_MS,
      maxActive: config.TASK_MAX_ACTIVE,
      logger,
    }),
  };
}
