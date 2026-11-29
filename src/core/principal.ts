import type { ServerContext } from "@modelcontextprotocol/server";

/** Principal used when the transport carries no verified identity (stdio, api-key). */
export const ANONYMOUS_PRINCIPAL = "anonymous";

/**
 * A stable key for whoever made this request, built from the verified OAuth
 * identity. Used to scope per-caller state such as tasks.
 *
 * Without OAuth there is no per-caller identity: stdio is a single local user and
 * an API key identifies the deployment, so every caller shares one principal.
 */
export function principalOf(ctx: ServerContext): string {
  const authInfo = ctx.http?.authInfo;
  if (!authInfo) return ANONYMOUS_PRINCIPAL;

  const subject = typeof authInfo.extra?.sub === "string" ? authInfo.extra.sub : "";
  return `${authInfo.clientId}:${subject}`;
}
