/**
 * The MCP Apps (UI) extension, implemented directly against the wire contract.
 *
 * The published `@modelcontextprotocol/ext-apps` helper package is v1-only — it
 * peer-depends on `@modelcontextprotocol/sdk@^1` and imports `server/zod-compat.js`,
 * a module v2 removed — and SDK objects must not cross the v1/v2 boundary. The
 * server side of the extension is only a MIME type, a `_meta` key and a resource,
 * so we inline those three constants instead of taking the dependency.
 *
 * @see https://modelcontextprotocol.io/specification/2026-07-28
 */

/** Capability id advertised in `capabilities.extensions`. */
export const UI_EXTENSION_ID = "io.modelcontextprotocol/ui";

/** MIME type marking a resource as a renderable MCP App. */
export const UI_RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";

/**
 * Builds the `_meta` a tool carries to declare which UI resource renders it.
 * Hosts that don't understand the extension ignore `_meta` and fall back to the
 * tool's text content, so every app-backed tool must still return readable text.
 */
export function uiToolMeta(resourceUri: string): Record<string, unknown> {
  return { ui: { resourceUri } };
}
