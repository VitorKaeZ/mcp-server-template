import { z } from "zod";
import { defineTool } from "../core/tool.js";
import { ToolError } from "../utils/errors.js";

/**
 * Example tool that consumes an external API through the injected HttpClient.
 *
 * It demonstrates the recommended pattern for API-key integrations:
 *   - the key is configured once via env (EXTERNAL_API_KEY) and injected into
 *     the shared client — the tool never touches process.env;
 *   - the tool guards on `hasApiKey` and fails with a clear ToolError instead
 *     of making a doomed request.
 *
 * Delete this file if your server doesn't call external APIs.
 */
export default defineTool({
  name: "get_resource",
  title: "Get Resource",
  description:
    "Fetches a resource by id from the configured external API. Requires EXTERNAL_API_BASE_URL (and EXTERNAL_API_KEY if the API needs auth).",
  inputSchema: {
    id: z.string().min(1).describe("Identifier of the resource to fetch"),
  },
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
  handler: async ({ id }, { httpClient, config, logger }) => {
    if (!config.EXTERNAL_API_BASE_URL) {
      throw new ToolError("EXTERNAL_API_BASE_URL is not configured.", "MISSING_CONFIG");
    }

    logger.debug({ id, hasApiKey: httpClient.hasApiKey }, "fetching resource");
    const data = await httpClient.get(`/resources/${encodeURIComponent(id)}`);

    return {
      content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    };
  },
});
