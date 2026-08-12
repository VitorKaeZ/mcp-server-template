/**
 * Minimal, transport-agnostic auth abstraction.
 *
 * Keeping the interface tiny (Interface Segregation) means new strategies —
 * JWT, OAuth introspection, mTLS, HMAC — can be added without touching the
 * transport or any consumer (Open/Closed). The HTTP layer depends only on this
 * interface, never on a concrete strategy (Dependency Inversion).
 */
import type { AuthInfo } from "@modelcontextprotocol/server";

export interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
}

export interface AuthResult {
  authenticated: boolean;
  /** Reason for failure, useful for logging/telemetry. */
  reason?: string;
  /**
   * Verified caller identity, when the strategy can establish one. Forwarded to
   * tool handlers as `ctx.mcp.http?.authInfo`. API-key auth leaves this unset:
   * a shared secret identifies the deployment, not a principal.
   */
  authInfo?: AuthInfo;
}

export interface AuthStrategy {
  /** Name for logs/diagnostics. */
  readonly name: string;
  /**
   * May be sync or async — API-key checks are a local comparison, while token
   * verification calls out to an authorization server.
   */
  authenticate(request: AuthRequest): AuthResult | Promise<AuthResult>;
}
