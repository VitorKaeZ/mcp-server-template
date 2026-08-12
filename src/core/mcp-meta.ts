import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  type ClientCapabilities,
  type Implementation,
  type ServerContext,
} from "@modelcontextprotocol/server";

/**
 * Typed accessors for the 2026-07-28 per-request `_meta` envelope.
 *
 * These exist because the SDK publishes `RequestMetaEnvelope` as `{}` (its dts
 * bundler flattens away the computed keys), so `ctx.mcpReq.envelope` cannot be
 * indexed without a cast. Keeping the casts in one place means the rest of the
 * codebase stays honest.
 *
 * On pre-2026 requests there is no envelope — every accessor returns `undefined`,
 * because identity arrives through the `initialize` handshake instead.
 */
function envelopeOf(ctx: ServerContext): Record<string, unknown> | undefined {
  return ctx.mcpReq.envelope as Record<string, unknown> | undefined;
}

/** Capabilities the client declared on this request. */
export function clientCapabilities(ctx: ServerContext): ClientCapabilities | undefined {
  return envelopeOf(ctx)?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined;
}

/** Name/version the client identified itself with on this request. */
export function clientInfo(ctx: ServerContext): Implementation | undefined {
  return envelopeOf(ctx)?.[CLIENT_INFO_META_KEY] as Implementation | undefined;
}

/**
 * Whether the client opted into a named extension, e.g. `io.modelcontextprotocol/ui`.
 *
 * Prefer this over `server.getClientCapabilities()`, which is always `undefined`
 * on the 2026 era since there is no handshake to record.
 */
export function supportsExtension(ctx: ServerContext, extensionId: string): boolean {
  return clientCapabilities(ctx)?.extensions?.[extensionId] !== undefined;
}
