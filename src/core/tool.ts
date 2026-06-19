import type { ZodRawShape, z } from "zod";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { ToolContext } from "./tool-context.js";

/**
 * The single contract every tool must satisfy (Liskov: any tool is
 * interchangeable behind this type). A tool lives in one file under
 * `src/tools/*.tool.ts` and is discovered + registered automatically.
 *
 * @typeParam Schema - the Zod raw shape describing the tool's input. The
 * handler's `args` are inferred from it, so inputs are typed end to end.
 */
export interface ToolDefinition<Schema extends ZodRawShape = ZodRawShape> {
  /** Unique tool name exposed to the MCP client (e.g. "get_current_weather"). */
  name: string;
  /** Human-friendly title shown in client UIs. */
  title?: string;
  /** What the tool does — surfaced to the model, so be descriptive. */
  description: string;
  /** Input schema as a Zod raw shape. Omit for tools that take no arguments. */
  inputSchema?: Schema;
  /** Optional behavior hints (readOnly, destructive, idempotent, …). */
  annotations?: ToolAnnotations;
  /** The implementation. Receives validated args and the injected context. */
  handler: ToolHandler<Schema>;
}

export type ToolHandler<Schema extends ZodRawShape> = (
  args: z.infer<z.ZodObject<Schema>>,
  context: ToolContext,
) => Promise<CallToolResult> | CallToolResult;

/**
 * Identity helper that exists purely for type inference and editor support:
 * authors call `defineTool({ ... })` and get full autocomplete on the handler
 * args derived from `inputSchema`. It performs no runtime work.
 */
export function defineTool<Schema extends ZodRawShape>(
  definition: ToolDefinition<Schema>,
): ToolDefinition<Schema> {
  return definition;
}

/** Runtime type guard used by the registry to validate discovered modules. */
export function isToolDefinition(value: unknown): value is ToolDefinition {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    typeof candidate.description === "string" &&
    typeof candidate.handler === "function"
  );
}
