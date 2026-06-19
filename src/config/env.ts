import { z } from "zod";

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

  // --- HTTP transport -------------------------------------------------------
  /** Port for the HTTP transport. Ignored when `TRANSPORT=stdio`. */
  PORT: z.coerce.number().int().positive().default(3000),
  /** Host/interface to bind the HTTP server to. */
  HOST: z.string().default("127.0.0.1"),

  // --- Server auth (protect THIS server) ------------------------------------
  /** When true, HTTP requests must present a valid API key. */
  REQUIRE_AUTH: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(false),
  /** Expected API key for inbound clients. Required when REQUIRE_AUTH=true. */
  MCP_API_KEY: z.string().min(1).optional(),

  // --- Outbound API (consume an external API from your tools) ---------------
  /** Base URL for the external API your tools may call. */
  EXTERNAL_API_BASE_URL: z.string().url().optional(),
  /** API key injected into outbound requests by the shared HTTP client. */
  EXTERNAL_API_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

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

  const env = parsed.data;

  // Cross-field invariant that a flat schema can't express on its own.
  if (env.REQUIRE_AUTH && !env.MCP_API_KEY) {
    throw new Error(
      "REQUIRE_AUTH=true but MCP_API_KEY is not set. Provide MCP_API_KEY or disable auth.",
    );
  }

  return env;
}
