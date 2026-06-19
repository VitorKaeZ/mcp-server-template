/**
 * Minimal, transport-agnostic auth abstraction.
 *
 * Keeping the interface tiny (Interface Segregation) means new strategies —
 * JWT, OAuth introspection, mTLS, HMAC — can be added without touching the
 * transport or any consumer (Open/Closed). The HTTP layer depends only on this
 * interface, never on a concrete strategy (Dependency Inversion).
 */
export interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
}

export interface AuthResult {
  authenticated: boolean;
  /** Reason for failure, useful for logging/telemetry. */
  reason?: string;
}

export interface AuthStrategy {
  /** Name for logs/diagnostics. */
  readonly name: string;
  authenticate(request: AuthRequest): AuthResult;
}
