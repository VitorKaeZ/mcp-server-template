/**
 * Domain error raised by tools (or the layers they call) when something goes
 * wrong in a way that should be reported back to the MCP client as a tool
 * error rather than crashing the process.
 */
export class ToolError extends Error {
  /** Optional machine-readable code for clients/telemetry. */
  readonly code: string;

  constructor(message: string, code = "TOOL_ERROR") {
    super(message);
    this.name = "ToolError";
    this.code = code;
  }
}

/** Raised by the outbound HTTP client for non-2xx responses. */
export class ExternalApiError extends ToolError {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message, "EXTERNAL_API_ERROR");
    this.name = "ExternalApiError";
    this.status = status;
  }
}

/** Normalize any thrown value into a readable message. */
export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown error";
}
