import { z } from "zod";

/**
 * Schemas describing what the weather tools return.
 *
 * These are advertised as each tool's `outputSchema`, which is what lets clients
 * validate `structuredContent` and lets hosts render results without guessing.
 * They mirror the domain interfaces in `./weather.js`; the round-trip is checked
 * by the tool tests.
 */
export const geoLocationSchema = z.object({
  name: z.string().describe("Resolved place name"),
  country: z.string().describe("Country name, may be empty when unknown"),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
});

export const currentWeatherSchema = z.object({
  location: geoLocationSchema,
  time: z.string().describe("Observation timestamp, ISO 8601"),
  temperature: z.number().describe("Air temperature in °C"),
  apparentTemperature: z.number().describe("Feels-like temperature in °C"),
  humidity: z.number().describe("Relative humidity, percent"),
  windSpeed: z.number().describe("Wind speed in km/h"),
  condition: z.string().describe("Human-readable sky condition"),
});

export const forecastDaySchema = z.object({
  date: z.string().describe("Calendar day, YYYY-MM-DD"),
  condition: z.string(),
  temperatureMax: z.number().describe("Daily high in °C"),
  temperatureMin: z.number().describe("Daily low in °C"),
  precipitationProbability: z.number().describe("Chance of precipitation, percent"),
});

export const forecastSchema = z.object({
  location: geoLocationSchema,
  days: z.array(forecastDaySchema),
});
