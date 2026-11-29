import { describe, expect, it } from "vitest";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer } from "../src/server.js";
import { fakeContext, fakeEnv, modernRequest, silentLogger } from "./helpers.js";

type JsonRpcPayload = {
  result?: Record<string, unknown> & {
    capabilities?: Record<string, unknown>;
    ttlMs?: number;
    cacheScope?: string;
  };
  error?: { code: number };
};

function handlerWith(env = fakeEnv()) {
  const context = fakeContext({ config: env });
  return createMcpHandler(() => createServer(context, silentLogger));
}

async function send(handler: ReturnType<typeof handlerWith>, request: Request) {
  const response = await handler.fetch(request);
  return { response, payload: (await response.json()) as JsonRpcPayload };
}

describe("cacheable list results (2026-07-28)", () => {
  it("stamps the configured freshness hints on server/discover and tools/list", async () => {
    const handler = handlerWith(fakeEnv({ LIST_CACHE_TTL_MS: 60_000, LIST_CACHE_SCOPE: "public" }));
    try {
      for (const method of ["server/discover", "tools/list"]) {
        const { payload } = await send(handler, modernRequest(method));
        expect(payload.result?.ttlMs, method).toBe(60_000);
        expect(payload.result?.cacheScope, method).toBe("public");
      }
    } finally {
      await handler.close();
    }
  });

  it("defaults to no caching, scoped to the client", async () => {
    const handler = handlerWith();
    try {
      const { payload } = await send(handler, modernRequest("tools/list"));
      expect(payload.result?.ttlMs).toBe(0);
      expect(payload.result?.cacheScope).toBe("private");
    } finally {
      await handler.close();
    }
  });
});

describe("deprecated surface stays off", () => {
  it("advertises no logging capability (SEP-2577: use stderr or OpenTelemetry)", async () => {
    const handler = handlerWith();
    try {
      const { payload } = await send(handler, modernRequest("server/discover"));
      const capabilities = payload.result?.capabilities ?? {};
      expect(capabilities).not.toHaveProperty("logging");
      expect(capabilities).toHaveProperty("tools");
    } finally {
      await handler.close();
    }
  });

  it("does not serve logging/setLevel, which 2026-07-28 removed", async () => {
    const handler = handlerWith();
    try {
      const { payload } = await send(
        handler,
        modernRequest("logging/setLevel", { level: "debug" }),
      );
      expect(payload.error).toBeDefined();
    } finally {
      await handler.close();
    }
  });

  it("does not open a standalone SSE stream (the deprecated HTTP+SSE transport)", async () => {
    const handler = handlerWith();
    try {
      const response = await handler.fetch(
        new Request("http://test.local/mcp", {
          method: "GET",
          headers: { accept: "text/event-stream" },
        }),
      );
      expect(response.status).toBe(405);
    } finally {
      await handler.close();
    }
  });
});
