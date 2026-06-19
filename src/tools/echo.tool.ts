import { z } from "zod";
import { defineTool } from "../core/tool.js";

/**
 * Minimal example tool with no external dependencies.
 *
 * Copy this file, rename it to `<something>.tool.ts`, adjust the schema and
 * handler — that's the entire process for adding a tool. The registry picks it
 * up automatically on the next start.
 */
export default defineTool({
  name: "echo",
  title: "Echo",
  description: "Returns the provided message back to the caller.",
  inputSchema: {
    message: z.string().min(1).describe("The text to echo back"),
  },
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
  },
  handler: ({ message }, { logger }) => {
    logger.debug({ message }, "echo invoked");
    return {
      content: [{ type: "text", text: message }],
    };
  },
});
