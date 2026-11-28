import type {
  CallToolResult,
  Icon,
  InputRequiredResult,
  ServerContext,
  StandardSchemaWithJSON,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import type { ToolContext } from "./tool-context.js";
import type { TaskCreatedResult } from "../tasks/task-runner.js";

/**
 * What a tool handler may return.
 *
 * `InputRequiredResult` is the 2026-07-28 multi-round-trip (MRTR) result: instead
 * of the server pushing an `elicitation/create` request at the client, the handler
 * returns `input_required` and the client retries the call carrying `inputResponses`.
 * `TaskCreatedResult` hands back a background task (Tasks extension); produce it
 * through `runAsTask`, never by hand.
 */
export type ToolResult = CallToolResult | InputRequiredResult | TaskCreatedResult;

/**
 * Everything a handler gets: the injected application context plus the SDK's
 * per-request context.
 *
 * `mcp` is what unlocks the protocol-level features — `mcp.mcpReq.signal`
 * (cancellation), `.notify` (progress), `.envelope` (client identity/capabilities),
 * `.inputResponses` / `.requestState` (MRTR), and `mcp.http?.authInfo` (OAuth identity).
 */
export interface ToolInvocation extends ToolContext {
  readonly mcp: ServerContext;
}

/** Resolves the handler's argument type from its schema; `{}` for schema-less tools. */
type InferArgs<S> = S extends StandardSchemaWithJSON
  ? StandardSchemaWithJSON.InferOutput<S>
  : Record<string, never>;

export type ToolHandler<S extends StandardSchemaWithJSON | undefined> = (
  args: InferArgs<S>,
  context: ToolInvocation,
) => ToolResult | Promise<ToolResult>;

/**
 * A tool, described declaratively.
 *
 * Schemas are [Standard Schema](https://standardschema.dev) values, so `z.object({...})`
 * is the default but ArkType or Valibot work identically.
 */
export interface ToolDefinition<S extends StandardSchemaWithJSON | undefined = undefined> {
  name: string;
  title?: string;
  description: string;
  /** Argument schema. Prefer `z.object({...})`; omit for zero-argument tools. */
  inputSchema?: S;
  /**
   * Advertised result shape. Once set, every non-error result MUST carry
   * `structuredContent` or the SDK rejects it with `-32602`.
   */
  outputSchema?: StandardSchemaWithJSON;
  annotations?: ToolAnnotations;
  icons?: Icon[];
  /** Free-form tool metadata. MCP Apps uses `_meta.ui.resourceUri`. */
  _meta?: Record<string, unknown>;
  handler: ToolHandler<S>;
}

/** Erased element type, for the heterogeneous array the registry collects. */
export type AnyToolDefinition = ToolDefinition<StandardSchemaWithJSON | undefined>;

/**
 * Identity helper that exists purely for type inference: it pins `S` from
 * `inputSchema` so `handler`'s `args` are typed without any explicit annotation.
 */
export function defineTool<S extends StandardSchemaWithJSON | undefined = undefined>(
  definition: ToolDefinition<S>,
): ToolDefinition<S> {
  return definition;
}

/**
 * Structural check used by the loader to reject modules that don't export a tool.
 * Deliberately shallow: schema validity is the schema library's job.
 */
export function isToolDefinition(value: unknown): value is AnyToolDefinition {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<AnyToolDefinition>;
  return (
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    typeof candidate.description === "string" &&
    typeof candidate.handler === "function"
  );
}
