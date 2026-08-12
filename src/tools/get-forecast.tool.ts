import { z } from "zod";
import { defineTool } from "../core/tool.js";
import { WeatherService } from "../services/weather.js";
import { forecastSchema } from "../services/weather.schemas.js";
import { uiToolMeta, WEATHER_PANEL_URI } from "../apps/register.js";

/**
 * Returns a multi-day daily forecast for a city via the Open-Meteo API.
 */
export default defineTool({
  name: "get_forecast",
  title: "Get Weather Forecast",
  description:
    "Get a daily weather forecast for a city for the next N days (1-16), including high/low temperatures and precipitation chance.",
  inputSchema: z.object({
    city: z.string().min(1).describe("City name, e.g. 'São Paulo' or 'Tokyo'"),
    days: z.number().int().min(1).max(16).default(3).describe("Number of forecast days (1-16)"),
    country: z
      .string()
      .length(2)
      .optional()
      .describe("Optional ISO-3166 country code to disambiguate, e.g. 'BR'"),
  }),
  outputSchema: forecastSchema,
  // MCP Apps: hosts that support the UI extension render this result in the panel.
  // Hosts that don't ignore `_meta` and fall back to the text content below.
  _meta: uiToolMeta(WEATHER_PANEL_URI),
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
  handler: async ({ city, days, country }, { httpClient, logger }) => {
    logger.debug({ city, days, country }, "fetching forecast");

    const weather = new WeatherService(httpClient);
    const forecast = await weather.getForecast(city, days, country);

    const lines = forecast.days.map(
      (d) =>
        `- ${d.date}: ${d.condition}, ${d.temperatureMin}°C–${d.temperatureMax}°C, ` +
        `precipitation ${d.precipitationProbability}%`,
    );

    const summary =
      `Forecast for ${forecast.location.name}, ${forecast.location.country}:\n` + lines.join("\n");

    return {
      content: [{ type: "text", text: summary }],
      structuredContent: forecast,
    };
  },
});
