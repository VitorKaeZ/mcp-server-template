import type { Logger } from "../core/logger.js";
import { ExternalApiError } from "../utils/errors.js";

export interface HttpClientOptions {
  baseUrl?: string | undefined;
  apiKey?: string | undefined;
  logger: Logger;
  /** Retries for transient failures (5xx / network). Default: 2. */
  maxRetries?: number;
  /** Per-request timeout in ms. Default: 10000. */
  timeoutMs?: number;
}

export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
}

/**
 * Thin, dependency-free wrapper around `fetch` for consuming external APIs.
 *
 * Responsibilities (SRP): inject the API key, build URLs, apply timeouts and a
 * small retry policy, and translate non-2xx responses into typed errors. Tools
 * receive an instance via the {@link ToolContext} (Dependency Inversion) and
 * never construct their own client.
 */
export class HttpClient {
  private readonly baseUrl: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly logger: Logger;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;

  constructor(options: HttpClientOptions) {
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.logger = options.logger.child({ component: "http-client" });
    this.maxRetries = options.maxRetries ?? 2;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  /** True when an API key is configured — handy for skipping/guarding tools. */
  get hasApiKey(): boolean {
    return Boolean(this.apiKey);
  }

  async request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...options.headers,
    };

    if (this.apiKey) headers["Authorization"] = `Bearer ${this.apiKey}`;

    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const method = options.method ?? "GET";

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.fetchWithTimeout(url, { method, headers, body });

        if (response.ok) {
          return (await this.parseBody(response)) as T;
        }

        // Retry transient server errors; fail fast on client errors.
        if (response.status >= 500 && attempt < this.maxRetries) {
          this.logger.warn({ url, status: response.status, attempt }, "retrying request");
          await delay(backoffMs(attempt));
          continue;
        }

        const text = await response.text().catch(() => "");
        throw new ExternalApiError(
          `Request to ${method} ${url} failed (${response.status}): ${text}`,
          response.status,
        );
      } catch (error) {
        const isLastAttempt = attempt >= this.maxRetries;
        if (error instanceof ExternalApiError || isLastAttempt) throw error;
        this.logger.warn({ url, attempt, err: error }, "network error, retrying");
        await delay(backoffMs(attempt));
      }
    }

    // Unreachable, but keeps the type checker satisfied.
    throw new ExternalApiError(`Request to ${url} exhausted retries`, 0);
  }

  get<T = unknown>(path: string, query?: RequestOptions["query"]): Promise<T> {
    return this.request<T>(path, { method: "GET", ...(query ? { query } : {}) });
  }

  post<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, { method: "POST", body });
  }

  private buildUrl(path: string, query?: RequestOptions["query"]): string {
    const base = /^https?:\/\//.test(path)
      ? path
      : `${(this.baseUrl ?? "").replace(/\/$/, "")}/${path.replace(/^\//, "")}`;

    if (!query) return base;

    const url = new URL(base);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private async parseBody(response: Response): Promise<unknown> {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) return response.json();
    return response.text();
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 5000);
}
