import type { McpServer } from "@modelcontextprotocol/server";
import type { Logger } from "../core/logger.js";
import { UI_EXTENSION_ID, UI_RESOURCE_MIME_TYPE } from "./ui-meta.js";
import { WEATHER_PANEL_HTML } from "./weather-panel.html.js";

export { UI_EXTENSION_ID, UI_RESOURCE_MIME_TYPE, uiToolMeta } from "./ui-meta.js";

/** URI of the weather panel app. Tools point at this via `_meta.ui.resourceUri`. */
export const WEATHER_PANEL_URI = "ui://mcp-template/weather-panel.html";

/**
 * Register the UI resources served by the MCP Apps extension.
 *
 * Note the `metadata` argument is required in SDK v2 (it was optional in v1).
 */
export function registerAppResources(server: McpServer, logger: Logger): void {
  server.registerResource(
    "Weather Panel",
    WEATHER_PANEL_URI,
    {
      title: "Weather Panel",
      description: "Interactive panel rendering current weather and forecasts.",
      mimeType: UI_RESOURCE_MIME_TYPE,
      // The panel is self-contained; deny all outbound network access.
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
    },
    () => ({
      contents: [
        {
          uri: WEATHER_PANEL_URI,
          mimeType: UI_RESOURCE_MIME_TYPE,
          text: WEATHER_PANEL_HTML,
        },
      ],
    }),
  );

  logger.debug({ uri: WEATHER_PANEL_URI, extension: UI_EXTENSION_ID }, "app resource registered");
}
