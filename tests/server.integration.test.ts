import { describe, expect, it } from "vitest";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createServer } from "../src/server.js";
import { WEATHER_PANEL_URI } from "../src/apps/register.js";
import { UI_RESOURCE_MIME_TYPE } from "../src/apps/ui-meta.js";
import { fakeContext, silentLogger } from "./helpers.js";

/**
 * End-to-end coverage of the 2026-07-28 wire.
 *
 * `createMcpHandler` is driven in-process by pointing the client transport's
 * `fetch` at it, which exercises the real serving path — envelope validation,
 * era selection, `resultType` stamping — without opening a socket.
 */
async function connect(mode: "auto" | "legacy") {
  const handler = createMcpHandler(() => createServer(fakeContext(), silentLogger));

  const client = new Client(
    { name: "test-client", version: "0.0.1" },
    { versionNegotiation: { mode } },
  );

  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
      fetch: ((url: string | URL | Request, init?: RequestInit) =>
        handler.fetch(new Request(url, init))) as typeof fetch,
    }),
  );

  return { client, handler };
}

/** A raw 2026-era `tools/call` for the MRTR tool, with the given client capabilities. */
function callPlanOutfit(capabilities: Record<string, unknown>): Request {
  return new Request("http://test.local/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-method": "tools/call",
      "mcp-name": "plan_outfit",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "plan_outfit",
        arguments: { city: "Lisbon" },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": capabilities,
          "io.modelcontextprotocol/clientInfo": { name: "raw", version: "0" },
        },
      },
    }),
  });
}

describe("2026-07-28 server", () => {
  it("negotiates the modern protocol era", async () => {
    const { client, handler } = await connect("auto");
    try {
      expect(client.getProtocolEra()).toBe("modern");
    } finally {
      await client.close();
      await handler.close();
    }
  });

  it("lists tools in deterministic (sorted) order", async () => {
    const { client, handler } = await connect("auto");
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);

      expect(names).toEqual([...names].sort());
      expect(names).toContain("get_current_weather");
      expect(names).toContain("get_forecast");
      expect(names).toContain("plan_outfit");
    } finally {
      await client.close();
      await handler.close();
    }
  });

  it("advertises the MCP Apps resource on tools that have a UI", async () => {
    const { client, handler } = await connect("auto");
    try {
      const { tools } = await client.listTools();
      const forecast = tools.find((t) => t.name === "get_forecast");

      expect(forecast?._meta).toEqual({ ui: { resourceUri: WEATHER_PANEL_URI } });
    } finally {
      await client.close();
      await handler.close();
    }
  });

  it("serves the MCP App UI resource with the app MIME type", async () => {
    const { client, handler } = await connect("auto");
    try {
      const result = await client.readResource({ uri: WEATHER_PANEL_URI });
      const [content] = result.contents;

      expect(content?.mimeType).toBe(UI_RESOURCE_MIME_TYPE);
      expect(String(content?.text)).toContain("<!doctype html>");
    } finally {
      await client.close();
      await handler.close();
    }
  });

  it("pauses a multi-round-trip tool with input_required", async () => {
    const handler = createMcpHandler(() => createServer(fakeContext(), silentLogger));

    // Drive the raw wire: the high-level client auto-fulfils elicitation, which
    // would hide the very result this test is about.
    const response = await handler.fetch(callPlanOutfit({ elicitation: { form: {} } }));

    const payload = (await response.json()) as {
      result?: {
        resultType?: string;
        requestState?: string;
        inputRequests?: Record<string, unknown>;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.result?.resultType).toBe("input_required");
    expect(payload.result?.inputRequests).toHaveProperty("preferences");
    // State must travel to the client: there is nowhere on the server to keep it.
    expect(typeof payload.result?.requestState).toBe("string");

    await handler.close();
  });

  it("refuses cleanly when the client cannot answer an input request", async () => {
    const handler = createMcpHandler(() => createServer(fakeContext(), silentLogger));

    const response = await handler.fetch(callPlanOutfit({}));
    const payload = (await response.json()) as {
      error?: { code?: number; data?: { requiredCapabilities?: unknown } };
    };

    // -32021 = MissingRequiredClientCapability. The refusal names what was missing
    // rather than failing the call opaquely.
    expect(payload.error?.code).toBe(-32021);
    expect(payload.error?.data?.requiredCapabilities).toEqual({ elicitation: { form: {} } });

    await handler.close();
  });

  it("is stateless: no session id is ever issued", async () => {
    const handler = createMcpHandler(() => createServer(fakeContext(), silentLogger));

    const response = await handler.fetch(
      new Request("http://test.local/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-method": "server/discover",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "server/discover",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocolVersion": "2026-07-28",
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        }),
      }),
    );

    const payload = (await response.json()) as {
      result?: { supportedVersions?: string[]; resultType?: string };
    };

    expect(response.headers.get("mcp-session-id")).toBeNull();
    expect(payload.result?.supportedVersions).toContain("2026-07-28");
    expect(payload.result?.resultType).toBe("complete");

    await handler.close();
  });
});

describe("backward compatibility", () => {
  it("serves pre-2026 clients from the same handler", async () => {
    const { client, handler } = await connect("legacy");
    try {
      expect(client.getProtocolEra()).toBe("legacy");

      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);

      expect(names).toContain("get_current_weather");
      expect(names).toContain("get_forecast");
    } finally {
      await client.close();
      await handler.close();
    }
  });
});
