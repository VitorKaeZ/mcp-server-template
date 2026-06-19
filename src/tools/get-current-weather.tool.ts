import { z } from "zod";
import { defineTool } from "../core/tool.js";
import { WeatherService } from "../services/weather.js";

/**
 * Returns the current weather for a city by consulting the Open-Meteo API
 * through the injected HttpClient. No API key required by default; to switch to
 * a keyed provider, set EXTERNAL_API_KEY and adjust WeatherService.
 */
export default defineTool({
  name: "get_current_weather",
  title: "Get Current Weather",
  description:
    "Get the current weather conditions for a city (temperature, humidity, wind and sky condition).",
  inputSchema: {
    city: z.string().min(1).describe("City name, e.g. 'São Paulo' or 'Tokyo'"),
    country: z
      .string()
      .length(2)
      .optional()
      .describe("Optional ISO-3166 country code to disambiguate, e.g. 'BR'"),
  },
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
  handler: async ({ city, country }, { httpClient, logger }) => {
    logger.debug({ city, country }, "fetching current weather");

    const weather = new WeatherService(httpClient);
    const current = await weather.getCurrentWeather(city, country);

    const summary =
      `Weather in ${current.location.name}, ${current.location.country}:\n` +
      `- Condition: ${current.condition}\n` +
      `- Temperature: ${current.temperature}°C (feels like ${current.apparentTemperature}°C)\n` +
      `- Humidity: ${current.humidity}%\n` +
      `- Wind: ${current.windSpeed} km/h\n` +
      `- Observed at: ${current.time}`;

    return {
      content: [{ type: "text", text: summary }],
      structuredContent: current as unknown as Record<string, unknown>,
    };
  },
});
