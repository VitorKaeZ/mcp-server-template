import { z } from "zod";

/** How inbound requests to this server are authenticated. */
export type AuthMode = "none" | "api-key" | "oauth";

/**
 * Parses a comma-separated env var into a trimmed list, or `undefined` when unset.
 * Used for the host/origin allowlists and OAuth scopes.
 */
const csv = z
  .string()
  .optional()
  .transform((v) =>
    v
      ? v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined,
  );

/**
 * Accepts a real boolean or the strings "true"/"false".
 *
 * zod v4 note: `.default()` short-circuits on `undefined` and takes a value of
 * the *output* type, so the default never runs through the transform. `z.stringbool()`
 * is the idiomatic v4 spelling but only accepts string input, which would break
 * callers that pass an actual boolean (notably the test helpers).
 */
const boolish = (fallback: boolean) =>
  z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(fallback);

/**
 * Single source of truth for runtime configuration.
 *
 * Every external knob lives here and is validated at startup, so the rest of
 * the codebase can depend on a typed, already-validated `Env` object instead of
 * reaching into `process.env` (Dependency Inversion: depend on the abstraction,
 * not on the global environment).
 */
const envSchema = z.object({
  /** Which transport to expose. `stdio` for local clients, `http` for remote. */
  TRANSPORT: z.enum(["stdio", "http"]).default("stdio"),

  /** Logging verbosity. */
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // --- Protocol -------------------------------------------------------------
  /**
   * How to treat pre-2026-07-28 clients. `stateless` serves them from the same
   * server factory; `reject` refuses them so only modern clients are accepted.
   */
  LEGACY_MODE: z.enum(["stateless", "reject"]).default("stateless"),
  /**
   * Response shape for HTTP. `auto` upgrades to SSE when a handler emits before
   * its result. WARNING: `json` drops every mid-call notification (progress).
   */
  RESPONSE_MODE: z.enum(["auto", "sse", "json"]).default("auto"),
  /** Freshness hint (ms) advertised on cacheable list results. 0 disables caching. */
  LIST_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(0),
  /** Whether shared intermediaries may cache list results. */
  LIST_CACHE_SCOPE: z.enum(["public", "private"]).default("private"),

  // --- HTTP transport -------------------------------------------------------
  /** Port for the HTTP transport. Ignored when `TRANSPORT=stdio`. */
  PORT: z.coerce.number().int().positive().default(3000),
  /** Host/interface to bind the HTTP server to. */
  HOST: z.string().default("127.0.0.1"),
  /** Public URL of this server, e.g. https://mcp.example.com/mcp. Required for OAuth. */
  MCP_PUBLIC_URL: z.url().optional(),
  /** Extra hostnames accepted by the DNS-rebinding guard (comma-separated). */
  ALLOWED_HOSTS: csv,
  /** Extra origins accepted by the CORS/origin guard (comma-separated). */
  ALLOWED_ORIGINS: csv,

  // --- Server auth (protect THIS server) ------------------------------------
  /**
   * Authentication mode. When omitted it is derived from REQUIRE_AUTH so existing
   * `.env` files keep working: REQUIRE_AUTH=true implies `api-key`.
   */
  AUTH_MODE: z.enum(["none", "api-key", "oauth"]).optional(),
  /** Legacy switch. Prefer AUTH_MODE; kept for backward compatibility. */
  REQUIRE_AUTH: boolish(false),
  /** Expected API key for inbound clients. Required when AUTH_MODE=api-key. */
  MCP_API_KEY: z.string().min(1).optional(),

  // --- OAuth 2.0 resource server (AUTH_MODE=oauth) --------------------------
  /** Authorization Server issuer URL. */
  OAUTH_ISSUER_URL: z.url().optional(),
  /** RFC 7662 token introspection endpoint. */
  OAUTH_INTROSPECTION_URL: z.url().optional(),
  /** Client credentials this resource server uses to call introspection. */
  OAUTH_CLIENT_ID: z.string().min(1).optional(),
  OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
  /** Scopes a token must carry to reach the MCP endpoint (comma-separated). */
  OAUTH_REQUIRED_SCOPES: csv,
  /** Human-readable resource name advertised in protected-resource metadata. */
  OAUTH_RESOURCE_NAME: z.string().min(1).optional(),
  /**
   * Accept tokens whose introspection response carries no `aud`. Off by default:
   * MCP servers MUST only accept tokens issued for them (RFC 8707), and a token
   * with no audience cannot prove that. Enable only for an IdP that never emits
   * `aud` on introspection, and prefer fixing the IdP.
   */
  OAUTH_ALLOW_MISSING_AUDIENCE: boolish(false),

  // --- Extensions -----------------------------------------------------------
  /** Signing key for MRTR request state. Must be at least 32 characters. */
  REQUEST_STATE_SECRET: z.string().min(32).optional(),
  /** Whether to advertise and serve the MCP Apps (UI) extension. */
  MCP_APPS_ENABLED: boolish(true),
  /**
   * Whether to advertise the Tasks extension (SEP-2663). Off by default: tasks
   * live in process memory here, so enable it for one replica or plug in a
   * shared TaskStore first.
   */
  TASKS_ENABLED: boolish(false),
  /** How long a task lives, from creation. Work still running then is aborted. */
  TASK_TTL_MS: z.coerce.number().int().min(1_000).default(600_000),
  /** Polling cadence suggested to clients for `tasks/get`. */
  TASK_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(2_000),
  /** Ceiling on concurrently running tasks. */
  TASK_MAX_ACTIVE: z.coerce.number().int().positive().default(100),

  // --- Outbound API (consume an external API from your tools) ---------------
  /** Base URL for the external API your tools may call. */
  EXTERNAL_API_BASE_URL: z.url().optional(),
  /** API key injected into outbound requests by the shared HTTP client. */
  EXTERNAL_API_KEY: z.string().min(1).optional(),
});

type RawEnv = z.infer<typeof envSchema>;

/** Validated configuration, with `AUTH_MODE` always resolved to a concrete mode. */
export type Env = Omit<RawEnv, "AUTH_MODE"> & { readonly AUTH_MODE: AuthMode };

/** Hosts for which an unauthenticated HTTP server is not a deployment mistake. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** true for https URLs, and for http URLs that point at the local machine. */
function isSecureOrLoopback(value: string): boolean {
  const url = new URL(value);
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
}

/**
 * Parse and validate the environment. Throws a readable error and exits the
 * process on misconfiguration so failures are loud and immediate.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const raw = parsed.data;
  // Derive the effective mode so downstream code never re-implements this rule.
  const authMode: AuthMode = raw.AUTH_MODE ?? (raw.REQUIRE_AUTH ? "api-key" : "none");
  const env: Env = { ...raw, AUTH_MODE: authMode };

  // Cross-field invariants that a flat schema can't express on its own.
  if (authMode === "api-key" && !env.MCP_API_KEY) {
    throw new Error(
      "REQUIRE_AUTH=true but MCP_API_KEY is not set. Provide MCP_API_KEY or disable auth.",
    );
  }

  if (authMode === "oauth") {
    const missing = (
      [
        ["OAUTH_ISSUER_URL", env.OAUTH_ISSUER_URL],
        ["OAUTH_INTROSPECTION_URL", env.OAUTH_INTROSPECTION_URL],
        ["MCP_PUBLIC_URL", env.MCP_PUBLIC_URL],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => name);

    if (missing.length > 0) {
      throw new Error(`AUTH_MODE=oauth requires ${missing.join(", ")} to be set.`);
    }

    // OAuth 2.1: every authorization-related URL must be https, except loopback
    // for local development. A plain-http introspection call would leak tokens.
    for (const [name, value] of [
      ["OAUTH_ISSUER_URL", env.OAUTH_ISSUER_URL],
      ["OAUTH_INTROSPECTION_URL", env.OAUTH_INTROSPECTION_URL],
      ["MCP_PUBLIC_URL", env.MCP_PUBLIC_URL],
    ] as const) {
      if (value && !isSecureOrLoopback(value)) {
        throw new Error(`${name} must use https (plain http is only allowed on loopback).`);
      }
    }
  }

  return env;
}

/**
 * Warn about configurations that are legal but dangerous. Separate from
 * {@link loadEnv} because it needs a logger, which is built from the env itself.
 */
export function warnAboutRiskyConfig(env: Env, warn: (message: string) => void): void {
  if (env.TRANSPORT === "http" && env.AUTH_MODE === "none" && !LOCAL_HOSTS.has(env.HOST)) {
    warn(
      `HTTP transport is bound to ${env.HOST} with AUTH_MODE=none: this server is reachable ` +
        `without authentication. Set AUTH_MODE=api-key or AUTH_MODE=oauth.`,
    );
  }

  if (env.AUTH_MODE === "oauth" && env.OAUTH_ALLOW_MISSING_AUDIENCE) {
    warn(
      "OAUTH_ALLOW_MISSING_AUDIENCE=true: tokens without an audience are accepted, so a token " +
        "issued for another resource may be replayed here. Configure the IdP to emit `aud`.",
    );
  }
}
