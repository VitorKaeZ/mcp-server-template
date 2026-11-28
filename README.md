# MCP Template

> Production-ready [Model Context Protocol](https://modelcontextprotocol.io) server template in TypeScript — **MCP 2026-07-28**, SOLID architecture, **dynamic tool registration**, dual transport (stdio + HTTP), and pluggable authentication.

![CI](https://github.com/VitorKaeZ/mcp-server-template/actions/workflows/ci.yml/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

Clone it, drop a file in `src/tools/`, and you have a new tool. No registry to edit, no boilerplate to wire.

---

## Highlights

- 🆕 **MCP 2026-07-28** — stateless core, `server/discover`, cache hints, and multi-round-trip tools, on the v2.4 TypeScript SDK. Pre-2026 clients keep working on the same endpoint.
- ⏳ **Tasks (optional)** — long-running tools hand back a task to poll, with cooperative cancellation, on clients that support the Tasks extension.
- 🔌 **Drop-in tools** — create `src/tools/<name>.tool.ts` and it's auto-discovered and registered at startup.
- 🧱 **SOLID by design** — clear seams between config, transport, registry, auth, and tools; dependencies injected, never reached for globally.
- 🚦 **Two transports** — `stdio` for local clients (Claude Desktop, Claude Code) and Streamable **HTTP** for remote deployments, from the same code.
- 🔐 **API key _or_ OAuth 2.0** — a shared secret for simple deployments, or a full RFC 9728 resource server for enterprise IdPs (Entra, Okta), selected by env.
- 🖼️ **MCP Apps** — tools can render an interactive UI panel in the conversation, with a text fallback for hosts that don't support it.
- ✅ **Quality baked in** — strict TypeScript, Zod validation, structured logging (pino), Vitest, ESLint + Prettier, GitHub Actions, Docker.

## Quick start

```bash
npm install
cp .env.example .env

npm run dev            # stdio transport, hot reload
# or
TRANSPORT=http npm run dev
```

Build and run for production:

```bash
npm run build
npm start
```

## Creating a tool

This is the whole workflow. Create a file ending in `.tool.ts` under `src/tools/`:

```ts
// src/tools/greet.tool.ts
import { z } from "zod";
import { defineTool } from "../core/tool.js";

export default defineTool({
  name: "greet",
  description: "Greets a person by name.",
  inputSchema: z.object({
    name: z.string().min(1).describe("Who to greet"),
  }),
  outputSchema: z.object({
    greeting: z.string(),
  }),
  handler: ({ name }, { logger }) => {
    logger.debug({ name }, "greeting");
    return {
      content: [{ type: "text", text: `Hello, ${name}!` }],
      structuredContent: { greeting: `Hello, ${name}!` },
    };
  },
});
```

Restart the server — `greet` is live. The `args` are fully typed from `inputSchema`, and the second argument is the injected [`ToolContext`](src/core/tool-context.ts) (`config`, `logger`, `httpClient`) plus `mcp`, the per-request MCP context.

A few things worth knowing:

- Schemas are [Standard Schema](https://standardschema.dev) values, so Zod is the default but ArkType or Valibot work unchanged.
- `outputSchema` is optional, but once declared every non-error result **must** carry `structuredContent`.
- Throwing a [`ToolError`](src/utils/errors.ts) returns a proper error _result_ to the model rather than aborting the call with a protocol error.
- Tools are registered in sorted order, because 2026-07-28 asks `tools/list` to be stable so clients and prompt caches can rely on it.

Need an external API? Use the injected client instead of `fetch`:

```ts
const data = await httpClient.get(`/resources/${id}`);
```

The bundled [get-current-weather.tool.ts](src/tools/get-current-weather.tool.ts) and [get-forecast.tool.ts](src/tools/get-forecast.tool.ts) are working references: they consult the free [Open-Meteo](https://open-meteo.com) API (no key needed) through the injected client and a dedicated [`WeatherService`](src/services/weather.ts).

## Configuration

All config is validated at startup in [src/config/env.ts](src/config/env.ts). See [.env.example](.env.example) for every supported variable and its defaults.

## Protocol versions and compatibility

This server speaks **MCP 2026-07-28**, which is a breaking redesign rather than an increment: there is no `initialize` handshake, no `Mcp-Session-Id`, and every request carries its protocol version and client capabilities in `_meta`. The server answers the new mandatory `server/discover` RPC, and the SDK stamps `resultType` and the `_meta` server-identity envelope on every response.

**Statelessness is the headline.** A fresh server instance is built per request, so there is nothing to keep in memory between calls and the process fits serverless and edge runtimes. Anything that must survive across calls travels in explicit, server-signed handles (see multi-round-trip tools below).

**Older clients still work.** `LEGACY_MODE=stateless` (the default) serves pre-2026 clients from the same endpoint and the same server factory, so today's hosts keep working while you develop against the new protocol. Set `LEGACY_MODE=reject` to accept only 2026 clients.

Two consequences worth remembering:

- `ping` no longer exists — use the `/health` HTTP route for liveness checks.
- Every 2026 request must carry the `MCP-Protocol-Version` header alongside `Mcp-Method`/`Mcp-Name`; SDK clients send them, hand-rolled clients must too (a missing header is a `400`/`-32020`).

### Deprecated and not supported

The template deliberately implements none of these. Tests in [`tests/protocol-surface.test.ts`](tests/protocol-surface.test.ts) keep it that way.

| Feature                                | Status                                    | Use instead                                                                               |
| -------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| Sampling (`sampling/createMessage`)    | Deprecated (SEP-2577)                     | Call your LLM provider directly from the tool                                             |
| Roots (`roots/list`)                   | Deprecated (SEP-2577)                     | Pass paths or scopes as tool parameters                                                   |
| Logging (`logging/setLevel`, messages) | Deprecated (SEP-2577); `setLevel` removed | Log to stderr (pino here) or OpenTelemetry                                                |
| HTTP+SSE transport (`GET /sse`)        | Deprecated                                | Streamable HTTP; a standalone `GET /mcp` answers `405`                                    |
| Dynamic Client Registration (DCR)      | Deprecated in favour of CIMD (PR #2858)   | Client ID Metadata Documents or pre-registration, configured on your authorization server |
| Server-initiated `elicitation/create`  | Removed in 2026-07-28                     | Return `input_required` (MRTR), see below                                                 |

Client registration is the authorization server's job, not this server's: the template is only an OAuth **resource server**, so supporting CIMD means choosing an IdP that accepts it.

## Inspecting the server

```bash
npm run inspect                        # stdio, negotiates 2026-07-28
npm run inspect -- http://localhost:3000/mcp
npm run inspect -- --legacy            # force the pre-2026 path
```

[`scripts/inspect.ts`](scripts/inspect.ts) connects with the v2 client and prints the negotiated protocol era, the tools (flagging which have a UI), the resources, and a sample call.

### Using the official MCP Inspector

Inspector 2.x is built on the v2 client and speaks 2026-07-28 — but **it connects on the legacy path by default**, because the SDK's own default is `versionNegotiation: { mode: "legacy" }`. Modern is opt-in. Point it at a config that pins the era:

```jsonc
// inspector.json
{
  "mcpServers": {
    "mcp-template": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp",
      "protocolEra": "modern", // "legacy" (default) | "auto" | "modern"
    },
  },
}
```

```bash
npx @modelcontextprotocol/inspector --config ./inspector.json --server mcp-template
```

Without `protocolEra`, you are testing the compatibility path: `server/discover`, the `_meta` envelope and `resultType` never come into play, and **multi-round-trip tools cannot work at all** — legacy stateless HTTP has no server-to-client request channel, so `plan_outfit` fails with a capability error that looks like a server bug but is not.

Two more things worth knowing:

- A `GET /mcp` returning `405` is expected and spec-compliant for stateless serving; the client handles it.
- The published Inspector 2.x packages omit `clients/web/static/` from their `files` list, so the MCP Apps sandbox fails with `ENOENT: … sandbox_proxy.html`. Until that is fixed upstream, copy the file from the repository's `main` branch into the installed package.

## Authentication

**Protect the server (inbound).** Two modes, selected by `AUTH_MODE`:

| Mode      | When to use                                    | How clients authenticate                                    |
| --------- | ---------------------------------------------- | ----------------------------------------------------------- |
| `api-key` | Single-tenant deployments, internal tools      | `Authorization: Bearer <key>` or `x-api-key: <key>`         |
| `oauth`   | Enterprise IdPs (Entra, Okta, Auth0, Keycloak) | OAuth 2.0 bearer token, validated by RFC 7662 introspection |

`api-key` is a constant-time comparison against `MCP_API_KEY`. Setting the older `REQUIRE_AUTH=true` still selects it, so existing `.env` files keep working.

`oauth` turns the server into a proper OAuth 2.0 **resource server**. It publishes RFC 9728 protected-resource metadata at `/.well-known/oauth-protected-resource`, so clients can discover the authorization server, and answers unauthenticated requests with a `401` carrying the correct `WWW-Authenticate` challenge. Tokens are checked for expiry and for audience (RFC 8707): a token minted for another resource is refused, and so is a token whose introspection response has **no** audience, since it cannot prove it was issued for this server. Set `OAUTH_ALLOW_MISSING_AUDIENCE=true` only for an IdP that never emits `aud` (the server warns at startup). All OAuth URLs (`MCP_PUBLIC_URL`, `OAUTH_ISSUER_URL`, `OAUTH_INTROSPECTION_URL`) must be https; plain http is accepted on loopback only, for local development. Verified identity reaches handlers as `ctx.mcp.http?.authInfo`.

Both modes sit behind the same [`AuthStrategy`](src/auth/auth-strategy.ts) interface, so a different scheme (mTLS, HMAC, local JWT verification) is a new file, not a transport change.

**Consume an external API (outbound).** Set `EXTERNAL_API_BASE_URL` / `EXTERNAL_API_KEY`. The shared [`HttpClient`](src/clients/http-client.ts) injects the key, applies timeouts and retries, and is handed to every tool via the context.

## MCP Apps: tools with a UI

A tool can render an interactive panel in the conversation instead of only returning text. Point it at a UI resource:

```ts
_meta: uiToolMeta("ui://mcp-template/weather-panel.html"),
```

The panel itself is registered in [src/apps/register.ts](src/apps/register.ts) and served as an `text/html;profile=mcp-app` resource. [get-forecast.tool.ts](src/tools/get-forecast.tool.ts) is a working example.

Hosts that don't support the extension ignore `_meta` and fall back to the tool's text content, so **always return readable text as well**. Set `MCP_APPS_ENABLED=false` to stop advertising the extension entirely.

The server side is implemented directly against the wire contract rather than via `@modelcontextprotocol/ext-apps`, which is still a v1-only package and cannot be mixed with the v2 SDK.

## Multi-round-trip tools

When a tool needs input mid-call, 2026-07-28 replaces server-initiated elicitation with **MRTR**: the handler returns `input_required` and the client retries the same call with the answers.

[plan-outfit.tool.ts](src/tools/plan-outfit.tool.ts) is a complete example. The pattern:

```ts
const previous = mcp.mcpReq.requestState?.<State>();

if (!previous) {
  return inputRequired({
    inputRequests: { preferences: inputRequired.elicit({ message, requestedSchema }) },
    requestState: await codec.mint({ phase: "awaiting-preferences", city }, mcp),
  });
}

const answers = acceptedContent(mcp.mcpReq.inputResponses, "preferences", schema);
```

Two rules that are easy to get wrong:

- `inputResponses` are **per round** and never accumulate. Thread everything the next round needs through `requestState` and switch on an explicit phase — never infer progress from which keys happen to be present.
- `requestState` is **signed, not encrypted**. It is readable by the client, so never put secrets in it. Set `REQUEST_STATE_SECRET` (32+ chars) in production; without it an ephemeral key is generated and paused calls break across restarts and replicas.

Clients must declare the `elicitation` capability. One that doesn't gets a clean `-32021` refusal naming what was missing, rather than an opaque failure.

## Long-running tools: the Tasks extension

`io.modelcontextprotocol/tasks` (SEP-2663) lets a tool answer with a **task** instead of a result: the client polls `tasks/get` until the task is `completed`, `failed` or `cancelled`, and the final `CallToolResult` arrives inline in that response. It is **off by default**; set `TASKS_ENABLED=true` to advertise it.

[compare-weather.tool.ts](src/tools/compare-weather.tool.ts) is a complete example. Wrap the work in `runAsTask` and write it once:

```ts
handler: async ({ cities }, invocation) =>
  runAsTask(invocation, async (signal) => {
    for (const city of cities) {
      if (signal.aborted) throw new ToolError("Cancelled.", "CANCELLED");
      // ... slow work
    }
    return { content: [{ type: "text", text: summary }] };
  }),
```

`runAsTask` returns a task only when the extension is enabled **and** the client declared it on that request (the extension forbids handing a task to a client that did not opt in). Everyone else, pre-2026 clients included, gets the result inline from the same code.

What the template enforces:

- **Unguessable, caller-scoped ids.** Task ids are random UUIDs and are scoped to the caller's OAuth identity (`clientId` + `sub`). Another caller's task answers exactly like an unknown one (`-32602`). Without OAuth every caller shares one principal, so treat task ids as secrets.
- **Limits.** Each task lives `TASK_TTL_MS` from creation; work still running then is aborted and the task fails. At most `TASK_MAX_ACTIVE` tasks run at once; beyond that the tool returns a `TASK_CAPACITY` error.
- **Cooperative cancellation.** `tasks/cancel` aborts the work's `AbortSignal` and discards a late result.
- **No leaks.** A thrown `ToolError` becomes a completed task with an error result; anything else fails the task with a generic message and is logged server-side only.

Two limits worth knowing:

- Task state sits behind the [`TaskStore`](src/tasks/task-store.ts) port with an in-memory default, so tasks die with the process and are not shared across replicas. Implement the port over Redis or a database before enabling tasks on more than one replica.
- A task-capable tool must not declare an `outputSchema`: SDK 2.4 validates the _immediate_ `tools/call` result against it, and a task carries no `structuredContent` yet. Returning `structuredContent` without a schema still works.

## Using with Claude Desktop

Add to `claude_desktop_config.json` (stdio):

```json
{
  "mcpServers": {
    "mcp-template": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-template/dist/index.js"]
    }
  }
}
```

## Architecture

```
src/
├── index.ts            Composition root: load config → pick transport
├── server.ts           Per-request server factory: capabilities, cache hints, registry
├── config/env.ts       Zod-validated environment (single source of truth)
├── core/
│   ├── tool.ts         ToolDefinition contract + defineTool() helper
│   ├── tool-registry.ts  Dynamic discovery & registration of *.tool.ts
│   ├── tool-context.ts   Dependency-injection container for handlers
│   ├── mcp-meta.ts     Typed access to the 2026 _meta request envelope
│   ├── request-state.ts  Signed state for multi-round-trip calls
│   ├── principal.ts    Caller identity used to scope per-caller state
│   └── logger.ts       Structured logging (to stderr, stdio-safe)
├── transports/         stdio (serveStdio) + Streamable HTTP (createMcpHandler)
├── auth/               AuthStrategy + API-key, OAuth bearer, token introspection
├── apps/               MCP Apps: UI resource and its wire constants
├── tasks/              Tasks extension: store port, runner, handlers, runAsTask
├── clients/            Shared HTTP client for outbound API calls
├── services/           Domain logic (e.g. WeatherService) used by tools
├── tools/              👈 your tools — one file each, auto-registered
└── utils/errors.ts     Typed errors
```

**How SOLID shows up here:**

- **S**ingle responsibility — one tool per file; registry, transport, config, and auth are each isolated.
- **O**pen/closed — add a tool or an auth strategy by adding a file; nothing existing changes.
- **L**iskov — every tool is interchangeable behind `ToolDefinition`.
- **I**nterface segregation — small, focused contracts (`ToolDefinition`, `AuthStrategy`).
- **D**ependency inversion — handlers depend on the injected `ToolContext`, never on globals.

## Scripts

| Script              | Purpose                                 |
| ------------------- | --------------------------------------- |
| `npm run dev`       | Run with hot reload (tsx)               |
| `npm run build`     | Clean `dist/` and compile               |
| `npm start`         | Run the compiled server                 |
| `npm run inspect`   | Connect as a client and dump the server |
| `npm run typecheck` | Type-check sources and tests            |
| `npm run lint`      | ESLint                                  |
| `npm run format`    | Prettier (write)                        |
| `npm test`          | Run the test suite (Vitest)             |

> `build` cleans `dist/` first on purpose: tools are discovered by scanning the output directory, so a stale `.tool.js` from an earlier build would otherwise still be served after you delete its source.

## Docker

```bash
docker build -t mcp-template .
docker run -p 3000:3000 -e AUTH_MODE=api-key -e MCP_API_KEY=secret mcp-template
```

Because the protocol is stateless, containers scale horizontally with no sticky sessions. Set `REQUEST_STATE_SECRET` to the same value across replicas so a multi-round-trip call can resume on any of them.

## License

MIT © Vitor Kaez
