import type { OAuthMetadata } from "@modelcontextprotocol/server";
import type { Env } from "../config/env.js";
import type { Logger } from "../core/logger.js";

/**
 * Fetch the Authorization Server's RFC 8414 metadata document.
 *
 * Done once at startup so a misconfigured issuer fails immediately and loudly,
 * rather than turning every client's first request into a confusing 500. Tries the
 * OAuth 2.0 path first, then the OpenID Connect one, since enterprise IdPs
 * (Entra, Okta) commonly serve only the latter.
 */
export async function fetchAuthorizationServerMetadata(
  config: Env,
  logger: Logger,
  timeoutMs = 5_000,
): Promise<OAuthMetadata> {
  // Guaranteed by env validation when AUTH_MODE=oauth.
  const issuer = config.OAUTH_ISSUER_URL!.replace(/\/$/, "");
  const candidates = [
    `${issuer}/.well-known/oauth-authorization-server`,
    `${issuer}/.well-known/openid-configuration`,
  ];

  const failures: string[] = [];

  for (const url of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });

      if (!response.ok) {
        failures.push(`${url} -> HTTP ${response.status}`);
        continue;
      }

      const metadata = (await response.json()) as OAuthMetadata;
      logger.info({ url, issuer: metadata.issuer }, "loaded authorization server metadata");
      return metadata;
    } catch (error) {
      failures.push(`${url} -> ${String(error)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(
    `Could not load authorization server metadata from OAUTH_ISSUER_URL:\n  ${failures.join("\n  ")}`,
  );
}
