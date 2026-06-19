import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Logger } from "./logger.js";
import type { ToolContext } from "./tool-context.js";
import { isToolDefinition, type ToolDefinition } from "./tool.js";
import { toErrorMessage } from "../utils/errors.js";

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
 */
export async function discoverTools(logger: Logger): Promise<ToolDefinition[]> {
  const dir = toolsDirectory();
  let entries: string[];

  try {
    entries = await readdir(dir);
  } catch (error) {
    logger.error({ dir, err: toErrorMessage(error) }, "could not read tools directory");
    return [];
  }

  const files = entries.filter((f) => TOOL_FILE_PATTERN.test(f) && !f.endsWith(".d.ts"));
  const tools: ToolDefinition[] = [];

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

  return tools;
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

    server.registerTool(
      tool.name,
      {
        description: tool.description,
        ...(tool.title ? { title: tool.title } : {}),
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
      },
      // The SDK passes already-validated args; we forward them with the context.
      ((args: Record<string, unknown>) => tool.handler(args as never, context)) as never,
    );

    registered += 1;
    logger.debug({ tool: tool.name }, "tool registered");
  }

  logger.info({ count: registered }, "tools registered");
  return registered;
}
