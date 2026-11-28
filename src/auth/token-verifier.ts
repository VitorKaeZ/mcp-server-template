import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";

/** Subset of RFC 7662 introspection response fields this verifier consumes. */
interface IntrospectionResponse {
  active: boolean;
  scope?: string;
  client_id?: string;
  exp?: number;
  aud?: string | string[];
  sub?: string;
  username?: string;
}

/**
 * Verifies bearer tokens against an OAuth 2.0 Authorization Server using RFC 7662
 * token introspection.
 *
 * Introspection (rather than local JWT validation) keeps the template provider-agnostic:
 * it works with opaque tokens and with any AS — Entra, Okta, Auth0, Keycloak — without
 * a JWKS client or an assumption about token format. For high-traffic deployments,
 * swap this for local JWT verification (e.g. `jose` + JWKS) behind the same interface.
 *
 * Uses `fetch` directly rather than the shared HttpClient because introspection is
 * form-encoded and authenticates with client credentials, while HttpClient is
 * JSON-only and injects its own outbound `Authorization` header.
 */
export class IntrospectionTokenVerifier implements OAuthTokenVerifier {
  private readonly introspectionUrl: string;
  private readonly clientId: string | undefined;
  private readonly clientSecret: string | undefined;
  private readonly expectedResource: URL;
  private readonly allowMissingAudience: boolean;
  private readonly logger: Logger;
  private readonly timeoutMs: number;

  constructor(config: Env, logger: Logger, timeoutMs = 5_000) {
    // loadEnv guarantees these when AUTH_MODE=oauth.
    this.introspectionUrl = config.OAUTH_INTROSPECTION_URL!;
    this.expectedResource = new URL(config.MCP_PUBLIC_URL!);
    this.clientId = config.OAUTH_CLIENT_ID;
    this.clientSecret = config.OAUTH_CLIENT_SECRET;
    this.allowMissingAudience = config.OAUTH_ALLOW_MISSING_AUDIENCE;
    this.logger = logger.child({ component: "token-verifier" });
    this.timeoutMs = timeoutMs;
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const data = await this.introspect(token);

    if (!data.active) {
      throw new OAuthError(OAuthErrorCode.InvalidToken, "Token is not active");
    }

    // The SDK rejects tokens without an expiry, and a token that never expires is
    // not something a resource server should accept anyway.
    if (typeof data.exp !== "number") {
      throw new OAuthError(
        OAuthErrorCode.InvalidToken,
        "Introspection response has no `exp`; refusing a token with no expiry",
      );
    }

    this.assertAudience(data);

    return {
      token,
      clientId: data.client_id ?? "",
      scopes: data.scope ? data.scope.split(" ").filter(Boolean) : [],
      expiresAt: data.exp,
      resource: this.expectedResource,
      ...(data.sub || data.username
        ? {
            extra: {
              ...(data.sub && { sub: data.sub }),
              ...(data.username && { username: data.username }),
            },
          }
        : {}),
    };
  }

  /**
   * RFC 8707: a token minted for a different resource must not be accepted here.
   * Skipping this is how a resource server becomes a confused deputy. A token with
   * no audience is refused too, unless OAUTH_ALLOW_MISSING_AUDIENCE says otherwise.
   */
  private assertAudience(data: IntrospectionResponse): void {
    if (data.aud === undefined) {
      if (this.allowMissingAudience) return;
      this.logger.warn("token has no audience");
      throw new OAuthError(
        OAuthErrorCode.InvalidToken,
        "Token has no audience, so it cannot be shown to be issued for this resource",
      );
    }

    const audiences = Array.isArray(data.aud) ? data.aud : [data.aud];
    const expected = this.expectedResource.href.replace(/#.*$/, "");
    const matches = audiences.some((aud) => aud.replace(/#.*$/, "") === expected);

    if (!matches) {
      this.logger.warn({ audiences, expected }, "token audience mismatch");
      throw new OAuthError(
        OAuthErrorCode.InvalidToken,
        `Token audience does not include this resource (${expected})`,
      );
    }
  }

  private async introspect(token: string): Promise<IntrospectionResponse> {
    const headers: Record<string, string> = {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    };

    const body = new URLSearchParams({ token, token_type_hint: "access_token" });

    // Prefer HTTP Basic (RFC 7662 §2.1); fall back to body params when only an id is set.
    if (this.clientId && this.clientSecret) {
      const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
      headers["authorization"] = `Basic ${credentials}`;
    } else if (this.clientId) {
      body.set("client_id", this.clientId);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(this.introspectionUrl, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
    } catch (error) {
      // A verifier must throw OAuthError; anything else surfaces as a 500 rather
      // than a 401, which would hide auth failures behind an outage-looking error.
      this.logger.error({ err: String(error) }, "introspection request failed");
      throw new OAuthError(OAuthErrorCode.ServerError, "Token introspection is unavailable");
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      this.logger.error({ status: response.status }, "introspection returned non-2xx");
      throw new OAuthError(OAuthErrorCode.ServerError, "Token introspection is unavailable");
    }

    return (await response.json()) as IntrospectionResponse;
  }
}
