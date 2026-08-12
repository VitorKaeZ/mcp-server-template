import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import type { Logger } from "./logger.js";
import type { ToolContext } from "./tool-context.js";
import { isToolDefinition, type AnyToolDefinition } from "./tool.js";
import { ToolError, toErrorMessage } from "../utils/errors.js";

/** Matches `*.tool.ts` (dev) and `*.tool.js` (built), ignoring declarations. */
const TOOL_FILE_PATTERN = /\.tool\.(js|ts)$/;

/** Resolve the tools directory relative to this module (works in src and dist). */
function toolsDirectory(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "tools");
}

/**
 * Discover every tool module by scanning the tools directory and importing it.
 *
 * This is what makes the template "drop a file and it works" (Open/Closed: add
 * behavior without editing the registry). Adding `src/tools/foo.tool.ts` is the
 * only step required to expose a new tool.
 *
 * Results are sorted by tool name: `tools/list` ordering must be deterministic so
 * clients can cache it and LLM prompt caches keep hitting (2026-07-28).
 */
export async function discoverTools(logger: Logger): Promise<AnyToolDefinition[]> {
  const dir = toolsDirectory();
  let entries: string[];

  try {
    entries = await readdir(dir);
  } catch (error) {
    logger.error({ dir, err: toErrorMessage(error) }, "could not read tools directory");
    return [];
  }

  // Sort filenames too, so import side effects happen in a stable order.
  const files = entries.filter((f) => TOOL_FILE_PATTERN.test(f) && !f.endsWith(".d.ts")).sort();
  const tools: AnyToolDefinition[] = [];

  for (const file of files) {
    const href = pathToFileURL(join(dir, file)).href;
    try {
      const module = (await import(href)) as { default?: unknown };
      const definition = module.default;

      if (!isToolDefinition(definition)) {
        logger.warn({ file }, "skipping: no valid default-exported tool definition");
        continue;
      }
      tools.push(definition);
    } catch (error) {
      logger.error({ file, err: toErrorMessage(error) }, "failed to import tool module");
    }
  }

  return tools.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Register all discovered tools on the given MCP server, wiring each handler to
 * the shared {@link ToolContext}. Duplicate names are rejected so collisions
 * fail loudly instead of silently shadowing each other.
 */
export async function registerTools(
  server: McpServer,
  context: ToolContext,
  logger: Logger,
): Promise<number> {
  const tools = await discoverTools(logger);
  const seen = new Set<string>();
  let registered = 0;

  for (const tool of tools) {
    if (seen.has(tool.name)) {
      logger.error({ tool: tool.name }, "duplicate tool name, skipping");
      continue;
    }
    seen.add(tool.name);

    const config = {
      description: tool.description,
      ...(tool.title ? { title: tool.title } : {}),
      ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
      ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
      ...(tool.annotations ? { annotations: tool.annotations } : {}),
      ...(tool.icons ? { icons: tool.icons } : {}),
      ...(tool._meta ? { _meta: tool._meta } : {}),
    };

    const invoke = async (args: unknown, mcp: ServerContext) => {
      try {
        return await tool.handler(args as never, { ...context, mcp });
      } catch (error) {
        // A thrown ToolError is a *tool* failure, not a protocol failure: report it
        // as an error result so hosts can show it to the model, rather than letting
        // it become a JSON-RPC error that aborts the call.
        if (error instanceof ToolError) {
          logger.warn({ tool: tool.name, err: error.message, code: error.code }, "tool failed");
          return {
            isError: true,
            content: [{ type: "text" as const, text: `${error.code}: ${error.message}` }],
          };
        }
        throw error;
      }
    };

    // Schema-less tools are invoked as `cb(ctx)`; schema'd tools as `cb(args, ctx)`.
    const callback = tool.inputSchema
      ? (args: unknown, mcp: ServerContext) => invoke(args, mcp)
      : (mcp: ServerContext) => invoke({}, mcp);

    server.registerTool(tool.name, config as never, callback as never);

    registered += 1;
    logger.debug({ tool: tool.name }, "tool registered");
  }

  logger.info({ count: registered }, "tools registered");
  return registered;
}
