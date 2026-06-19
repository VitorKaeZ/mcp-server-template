import { ToolError } from "../utils/errors.js";

/**
 * Narrow contract the service depends on (Interface Segregation): it only needs
 * to issue GET requests. The shared {@link HttpClient} satisfies it, and tests
 * can pass a tiny stub without standing up a real client.
 */
export interface HttpGetter {
  get<T = unknown>(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): Promise<T>;
}

const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

export interface GeoLocation {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface CurrentWeather {
  location: GeoLocation;
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  condition: string;
}

export interface ForecastDay {
  date: string;
  condition: string;
  temperatureMax: number;
  temperatureMin: number;
  precipitationProbability: number;
}

export interface Forecast {
  location: GeoLocation;
  days: ForecastDay[];
}

/**
 * Weather domain logic, decoupled from both the MCP layer and the concrete HTTP
 * client. It turns Open-Meteo's raw payloads into typed domain objects so the
 * tools stay thin. Swap the provider here without touching any tool.
 */
export class WeatherService {
  constructor(private readonly http: HttpGetter) {}

  /** Resolve a place name to coordinates. Throws if nothing matches. */
  async geocode(city: string, country?: string): Promise<GeoLocation> {
    const response = await this.http.get<GeocodingResponse>(GEOCODING_URL, {
      name: city,
      count: 1,
      language: "en",
      format: "json",
      ...(country ? { country } : {}),
    });

    const match = response.results?.[0];
    if (!match) {
      throw new ToolError(`No location found for "${city}".`, "LOCATION_NOT_FOUND");
    }

    return {
      name: match.name,
      country: match.country ?? "",
      latitude: match.latitude,
      longitude: match.longitude,
      timezone: match.timezone ?? "auto",
    };
  }

  async getCurrentWeather(city: string, country?: string): Promise<CurrentWeather> {
    const location = await this.geocode(city, country);

    const response = await this.http.get<CurrentResponse>(FORECAST_URL, {
      latitude: location.latitude,
      longitude: location.longitude,
      current:
        "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code",
      timezone: "auto",
    });

    const c = response.current;
    if (!c) throw new ToolError("Weather provider returned no data.", "EMPTY_RESPONSE");

    return {
      location,
      time: c.time,
      temperature: c.temperature_2m,
      apparentTemperature: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      windSpeed: c.wind_speed_10m,
      condition: describeWeatherCode(c.weather_code),
    };
  }

  async getForecast(city: string, days: number, country?: string): Promise<Forecast> {
    const location = await this.geocode(city, country);

    const response = await this.http.get<ForecastResponse>(FORECAST_URL, {
      latitude: location.latitude,
      longitude: location.longitude,
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      forecast_days: days,
      timezone: "auto",
    });

    const d = response.daily;
    if (!d) throw new ToolError("Weather provider returned no data.", "EMPTY_RESPONSE");

    const forecast: ForecastDay[] = d.time.map((date, i) => ({
      date,
      condition: describeWeatherCode(d.weather_code[i] ?? 0),
      temperatureMax: d.temperature_2m_max[i] ?? Number.NaN,
      temperatureMin: d.temperature_2m_min[i] ?? Number.NaN,
      precipitationProbability: d.precipitation_probability_max[i] ?? 0,
    }));

    return { location, days: forecast };
  }
}

// --- Raw provider response shapes (Open-Meteo) -------------------------------

interface GeocodingResponse {
  results?: Array<{
    name: string;
    country?: string;
    latitude: number;
    longitude: number;
    timezone?: string;
  }>;
}

interface CurrentResponse {
  current?: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    wind_speed_10m: number;
    weather_code: number;
  };
}

interface ForecastResponse {
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
  };
}

/** WMO weather interpretation codes → human-readable text. */
const WEATHER_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow fall",
  73: "Moderate snow fall",
  75: "Heavy snow fall",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

export function describeWeatherCode(code: number): string {
  return WEATHER_CODES[code] ?? `Unknown (code ${code})`;
}
