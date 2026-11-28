import { z } from "zod";
import { defineTool } from "../core/tool.js";
import { WeatherService, type CurrentWeather } from "../services/weather.js";
import { runAsTask } from "../tasks/run-as-task.js";
import { ToolError } from "../utils/errors.js";

const MAX_CITIES = 5;

/**
 * Demonstrates the Tasks extension (SEP-2663).
 *
 * The same handler serves every client: `runAsTask` returns a task to clients
 * that opted in (when TASKS_ENABLED) and answers inline for everyone else. The
 * work checks its AbortSignal between cities, which is what makes `tasks/cancel`
 * cooperative rather than a no-op.
 *
 * No `outputSchema` on purpose: SDK 2.4 checks the *immediate* tools/call result
 * against it, and a task result carries no `structuredContent` yet, so declaring
 * one makes every task fail validation. `structuredContent` is still returned.
 */
export default defineTool({
  name: "compare_weather",
  title: "Compare Weather Across Cities",
  description:
    "Compare the current weather in 2 to 5 cities and name the warmest and coldest. " +
    "Clients that support the Tasks extension may receive a task to poll instead of an immediate answer.",
  inputSchema: z.object({
    cities: z
      .array(z.string().min(1).max(100))
      .min(2)
      .max(MAX_CITIES)
      .describe("City names, e.g. ['Lisbon', 'Porto']"),
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
  handler: async ({ cities }, invocation) =>
    runAsTask(invocation, async (signal) => {
      const weather = new WeatherService(invocation.httpClient);
      const readings: CurrentWeather[] = [];

      for (const city of cities) {
        if (signal.aborted) throw new ToolError("The comparison was cancelled.", "CANCELLED");
        readings.push(await weather.getCurrentWeather(city));
      }

      const byTemperature = [...readings].sort((a, b) => a.temperature - b.temperature);
      const coldest = byTemperature[0]!.location.name;
      const warmest = byTemperature[byTemperature.length - 1]!.location.name;

      const lines = readings.map(
        (r) => `- ${r.location.name}, ${r.location.country}: ${r.temperature}°C, ${r.condition}`,
      );

      return {
        content: [
          {
            type: "text",
            text: `${lines.join("\n")}\nWarmest: ${warmest}. Coldest: ${coldest}.`,
          },
        ],
        structuredContent: { readings, warmest, coldest },
      };
    }),
});
