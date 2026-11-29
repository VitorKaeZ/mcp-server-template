import { z } from "zod";
import { ProtocolError, ProtocolErrorCode, type McpServer } from "@modelcontextprotocol/server";
import { principalOf } from "../core/principal.js";
import type { TaskRunner } from "./task-runner.js";

/** Extension id advertised in `capabilities.extensions` (SEP-2663). */
export const TASKS_EXTENSION_ID = "io.modelcontextprotocol/tasks";

// Loose objects: the request `_meta` envelope rides along in params.
const taskIdParams = z.looseObject({ taskId: z.string().min(1).max(128) });
const taskUpdateParams = z.looseObject({
  taskId: z.string().min(1).max(128),
  inputResponses: z.record(z.string(), z.unknown()).optional(),
});

/** Same answer for unknown, expired and someone else's task, so ids cannot be probed. */
function taskNotFound(): ProtocolError {
  return new ProtocolError(
    ProtocolErrorCode.InvalidParams,
    "Failed to retrieve task: Task not found",
  );
}

/**
 * Serve `tasks/get`, `tasks/update` and `tasks/cancel`.
 *
 * Registered with explicit schemas: on a 2026-07-28 connection the SDK (2.3+)
 * only routes these extension methods when the handler declares its own schema.
 * `tasks/update` is acknowledged but never needed here, because no tool in this
 * template parks a task in `input_required`.
 */
export function registerTaskHandlers(server: McpServer, runner: TaskRunner): void {
  server.server.setRequestHandler(
    "tasks/get",
    { params: taskIdParams },
    async ({ taskId }, ctx) => {
      const view = await runner.get(taskId, principalOf(ctx));
      if (!view) throw taskNotFound();
      return view;
    },
  );

  server.server.setRequestHandler(
    "tasks/update",
    { params: taskUpdateParams },
    async ({ taskId }, ctx) => {
      if (!(await runner.get(taskId, principalOf(ctx)))) throw taskNotFound();
      return {};
    },
  );

  server.server.setRequestHandler(
    "tasks/cancel",
    { params: taskIdParams },
    async ({ taskId }, ctx) => {
      if (!(await runner.cancel(taskId, principalOf(ctx)))) throw taskNotFound();
      return {};
    },
  );
}
