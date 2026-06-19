import { timingSafeEqual } from "node:crypto";
import type { AuthRequest, AuthResult, AuthStrategy } from "./auth-strategy.js";

/**
 * Authenticates inbound requests with a shared API key, accepted either as
 * `Authorization: Bearer <key>` or `x-api-key: <key>`.
 *
 * Comparison is constant-time to avoid leaking the key through timing.
 */
export class ApiKeyStrategy implements AuthStrategy {
  readonly name = "api-key";
  private readonly expected: Buffer;

  constructor(expectedKey: string) {
    this.expected = Buffer.from(expectedKey);
  }

  authenticate(request: AuthRequest): AuthResult {
    const provided = this.extractKey(request.headers);
    if (!provided) {
      return { authenticated: false, reason: "missing credentials" };
    }
    if (!this.matches(provided)) {
      return { authenticated: false, reason: "invalid api key" };
    }
    return { authenticated: true };
  }

  private extractKey(headers: AuthRequest["headers"]): string | undefined {
    const apiKeyHeader = first(headers["x-api-key"]);
    if (apiKeyHeader) return apiKeyHeader;

    const authHeader = first(headers["authorization"]);
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      return authHeader.slice(7).trim();
    }
    return undefined;
  }

  private matches(provided: string): boolean {
    const providedBuf = Buffer.from(provided);
    // timingSafeEqual requires equal lengths; bail early but still constant-ish.
    if (providedBuf.length !== this.expected.length) return false;
    return timingSafeEqual(providedBuf, this.expected);
  }
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
