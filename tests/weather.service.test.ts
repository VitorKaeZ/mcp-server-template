import { describe, expect, it, vi } from "vitest";
import { WeatherService, type HttpGetter } from "../src/services/weather.js";

/** Stub HttpGetter that returns canned payloads per URL. */
function stubHttp(responses: Record<string, unknown>): HttpGetter {
  return {
    get: vi.fn(async (url: string) => {
      const key = Object.keys(responses).find((k) => url.includes(k));
      if (!key) throw new Error(`unexpected url: ${url}`);
      return responses[key];
    }),
  } as unknown as HttpGetter;
}

const GEO = {
  results: [
    { name: "Tokyo", country: "Japan", latitude: 35.6, longitude: 139.7, timezone: "Asia/Tokyo" },
  ],
};

describe("WeatherService", () => {
  it("maps current weather into a domain object", async () => {
    const http = stubHttp({
      "geocoding-api": GEO,
      "v1/forecast": {
        current: {
          time: "2026-06-19T12:00",
          temperature_2m: 24,
          apparent_temperature: 25,
          relative_humidity_2m: 60,
          wind_speed_10m: 10,
          weather_code: 2,
        },
      },
    });

    const result = await new WeatherService(http).getCurrentWeather("Tokyo");

    expect(result.location.name).toBe("Tokyo");
    expect(result.temperature).toBe(24);
    expect(result.condition).toBe("Partly cloudy");
  });

  it("maps a multi-day forecast", async () => {
    const http = stubHttp({
      "geocoding-api": GEO,
      "v1/forecast": {
        daily: {
          time: ["2026-06-19", "2026-06-20"],
          weather_code: [0, 61],
          temperature_2m_max: [28, 22],
          temperature_2m_min: [18, 15],
          precipitation_probability_max: [0, 80],
        },
      },
    });

    const result = await new WeatherService(http).getForecast("Tokyo", 2);

    expect(result.days).toHaveLength(2);
    expect(result.days[0]?.condition).toBe("Clear sky");
    expect(result.days[1]?.precipitationProbability).toBe(80);
  });

  it("throws a typed error when the location is unknown", async () => {
    const http = stubHttp({ "geocoding-api": { results: [] } });
    await expect(new WeatherService(http).getCurrentWeather("Nowhereville")).rejects.toThrow(
      /No location found/,
    );
  });
});
