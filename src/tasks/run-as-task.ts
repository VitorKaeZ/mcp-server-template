import type { CallToolResult } from "@modelcontextprotocol/server";
import { supportsExtension } from "../core/mcp-meta.js";
import { principalOf } from "../core/principal.js";
import type { ToolInvocation, ToolResult } from "../core/tool.js";
import { TASKS_EXTENSION_ID } from "./register-tasks.js";
import type { TaskWork } from "./task-runner.js";

/**
 * Run a tool's work as a task when allowed, inline otherwise.
 *
 * A task is returned only when the extension is enabled AND this request's
 * client declared it: the extension forbids handing a task to a client that did
 * not opt in, and pre-2026 clients never can. Inline runs reuse the request's own
 * cancellation signal, so the work is written once for both paths.
 */
export async function runAsTask(invocation: ToolInvocation, work: TaskWork): Promise<ToolResult> {
  const { config, mcp, taskRunner } = invocation;

  if (!config.TASKS_ENABLED || !supportsExtension(mcp, TASKS_EXTENSION_ID)) {
    return work(mcp.mcpReq.signal) as Promise<CallToolResult>;
  }

  return taskRunner.start(principalOf(mcp), work);
}
