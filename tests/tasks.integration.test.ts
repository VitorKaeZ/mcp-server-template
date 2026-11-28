import { afterEach, describe, expect, it } from "vitest";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer } from "../src/server.js";
import { TASKS_EXTENSION_ID } from "../src/tasks/register-tasks.js";
import type { HttpGetter } from "../src/services/weather.js";
import { fakeContext, fakeEnv, modernRequest, silentLogger } from "./helpers.js";

/** Open-Meteo stand-in: every city resolves and reports 21°C, clear sky. */
const fakeWeatherApi: HttpGetter = {
  async get<T>(url: string, query?: Record<string, unknown>): Promise<T> {
    if (url.includes("geocoding")) {
      const name = String(query?.name ?? "Somewhere");
      return {
        results: [{ name, country: "Testland", latitude: 1, longitude: 2, timezone: "UTC" }],
      } as T;
    }
    return {
      current: {
        time: "2026-11-28T12:00",
        temperature_2m: 21,
        apparent_temperature: 21,
        relative_humidity_2m: 50,
        wind_speed_10m: 5,
        weather_code: 0,
      },
    } as T;
  },
};

const OPTED_IN = { extensions: { [TASKS_EXTENSION_ID]: {} } };

type Payload = { result?: Record<string, unknown>; error?: { code: number } };

let handler: ReturnType<typeof createMcpHandler> | undefined;

function serve(tasksEnabled: boolean) {
  const context = fakeContext({
    config: fakeEnv({ TASKS_ENABLED: tasksEnabled }),
    httpClient: fakeWeatherApi as never,
  });
  handler = createMcpHandler(() => createServer(context, silentLogger));
  return handler;
}

async function call(request: Request): Promise<Payload> {
  const response = await handler!.fetch(request);
  return (await response.json()) as Payload;
}

const compare = (capabilities: Record<string, unknown>) =>
  modernRequest(
    "tools/call",
    { name: "compare_weather", arguments: { cities: ["Lisbon", "Porto"] } },
    { name: "compare_weather", capabilities },
  );

const tasksGet = (taskId: string) =>
  modernRequest("tasks/get", { taskId }, { name: taskId, capabilities: OPTED_IN });

async function pollUntilTerminal(taskId: string): Promise<Payload> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const payload = await call(tasksGet(taskId));
    if (payload.result?.status !== "working") return payload;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("task never finished");
}

afterEach(async () => {
  await handler?.close();
  handler = undefined;
});

describe("Tasks extension (opt-in)", () => {
  it("is advertised only when enabled", async () => {
    serve(false);
    const off = await call(modernRequest("server/discover"));
    expect(off.result?.capabilities).not.toHaveProperty(["extensions", TASKS_EXTENSION_ID]);
    await handler!.close();

    serve(true);
    const on = await call(modernRequest("server/discover"));
    expect(on.result?.capabilities).toHaveProperty(["extensions", TASKS_EXTENSION_ID]);
  });

  it("returns a task to an opted-in client and delivers the result through tasks/get", async () => {
    serve(true);

    const created = await call(compare(OPTED_IN));
    expect(created.result).toMatchObject({ resultType: "task", status: "working" });

    const done = await pollUntilTerminal(String(created.result?.taskId));
    expect(done.result).toMatchObject({ resultType: "complete", status: "completed" });
    expect(JSON.stringify(done.result?.result)).toContain("Lisbon");
  });

  it("answers inline when the client did not opt in", async () => {
    serve(true);

    const payload = await call(compare({}));

    expect(payload.result?.resultType).toBe("complete");
    expect(payload.result).toHaveProperty("content");
  });

  it("answers inline when the extension is disabled, even for an opted-in client", async () => {
    serve(false);

    const payload = await call(compare(OPTED_IN));

    expect(payload.result?.resultType).toBe("complete");
  });

  it("reports an unknown task id as invalid params", async () => {
    serve(true);

    const payload = await call(tasksGet("00000000-0000-4000-8000-000000000000"));

    expect(payload.error?.code).toBe(-32602);
  });

  it("acknowledges tasks/cancel and then shows the task as cancelled", async () => {
    serve(true);
    const created = await call(compare(OPTED_IN));
    const taskId = String(created.result?.taskId);

    const ack = await call(
      modernRequest("tasks/cancel", { taskId }, { name: taskId, capabilities: OPTED_IN }),
    );
    expect(ack.result?.resultType).toBe("complete");

    const view = await call(tasksGet(taskId));
    expect(["cancelled", "completed"]).toContain(view.result?.status);
  });
});
