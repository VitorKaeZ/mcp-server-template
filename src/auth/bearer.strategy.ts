import {
  OAuthError,
  verifyBearerToken,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import type { AuthRequest, AuthResult, AuthStrategy } from "./auth-strategy.js";

export interface BearerStrategyOptions {
  verifier: OAuthTokenVerifier;
  /** Scopes the token must carry to be accepted. */
  requiredScopes?: string[];
  /** Advertised in the `WWW-Authenticate` challenge (RFC 9728). */
  resourceMetadataUrl?: string;
}

/**
 * OAuth 2.0 Bearer authentication behind the transport-agnostic {@link AuthStrategy}.
 *
 * Over Express the SDK's `requireBearerAuth` middleware is mounted instead, because
 * it emits the spec-correct `WWW-Authenticate` challenge and populates `req.auth`
 * for the handler. This class exists so the same verification is reachable from
 * stdio, tests, and any host that isn't Express — both paths share one verifier,
 * so they cannot drift.
 */
export class BearerTokenStrategy implements AuthStrategy {
  readonly name = "oauth-bearer";

  constructor(private readonly options: BearerStrategyOptions) {}

  async authenticate(request: AuthRequest): Promise<AuthResult> {
    const header = request.headers["authorization"] ?? request.headers["Authorization"];
    const value = Array.isArray(header) ? header[0] : header;

    if (!value) {
      return { authenticated: false, reason: "missing credentials" };
    }

    try {
      const authInfo = await verifyBearerToken(value, this.options);
      return { authenticated: true, authInfo };
    } catch (error) {
      return {
        authenticated: false,
        reason: error instanceof OAuthError ? error.code : "invalid token",
      };
    }
  }
}
