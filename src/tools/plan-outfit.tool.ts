import { z } from "zod";
import { acceptedContent, inputRequired } from "@modelcontextprotocol/server";
import { defineTool } from "../core/tool.js";
import { getRequestStateCodec } from "../core/request-state.js";
import { WeatherService } from "../services/weather.js";

/**
 * Demonstrates the 2026-07-28 multi-round-trip (MRTR) pattern.
 *
 * Instead of the server pushing an `elicitation/create` request at the client
 * (the 2025 model, removed in 2026), the handler *returns* `input_required` with
 * the questions it needs answered. The client collects the answers and retries the
 * same call carrying `inputResponses` plus the opaque `requestState` we minted.
 *
 * Two consequences worth internalising:
 *  - `inputResponses` are per-round and never accumulated, so everything the next
 *    round needs must be threaded through `requestState`. Switch on the phase;
 *    never infer progress from which response keys happen to be present.
 *  - Over *legacy stateless HTTP* there is no server-to-client request path, so a
 *    pre-2026 client gets a clean capability refusal instead of a prompt. On stdio
 *    the SDK's legacy shim bridges it.
 */

const PREFERENCE_SCHEMA = {
  type: "object" as const,
  properties: {
    units: {
      type: "string" as const,
      title: "Temperature units",
      enum: ["celsius", "fahrenheit"],
      description: "Which units to plan in",
    },
    activity: {
      type: "string" as const,
      title: "Activity",
      description: "What you'll be doing outdoors, e.g. 'running' or 'sightseeing'",
    },
  },
  required: ["units", "activity"],
};

const preferenceResponseSchema = z.object({
  units: z.enum(["celsius", "fahrenheit"]),
  activity: z.string().min(1),
});

/**
 * Phases of this call, carried across rounds in the signed request state.
 *
 * A plain type rather than a schema: the state never crosses an unverified
 * boundary — the SDK authenticates the signature before the handler sees it.
 */
type State = {
  phase: "awaiting-preferences";
  city: string;
  country?: string;
};

export default defineTool({
  name: "plan_outfit",
  title: "Plan an Outfit for the Weather",
  description:
    "Suggest what to wear given a city's current weather. Asks for your preferred units and activity before answering.",
  inputSchema: z.object({
    city: z.string().min(1).describe("City name, e.g. 'São Paulo' or 'Tokyo'"),
    country: z
      .string()
      .length(2)
      .optional()
      .describe("Optional ISO-3166 country code to disambiguate, e.g. 'BR'"),
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: true,
  },
  handler: async ({ city, country }, { httpClient, logger, config, mcp }) => {
    const codec = getRequestStateCodec<State>(config, logger);

    // Already verified and decoded by the SDK: `requestState.verify` is wired into
    // ServerOptions in server.ts, so a forged or expired state never reaches here.
    const previous = mcp.mcpReq.requestState?.<State>();

    // Round 1: nothing known yet, so ask.
    if (!previous) {
      logger.debug({ city }, "requesting outfit preferences");
      return inputRequired({
        inputRequests: {
          preferences: inputRequired.elicit({
            message: `How should I plan for ${city}?`,
            requestedSchema: PREFERENCE_SCHEMA,
          }),
        },
        requestState: await codec.mint(
          { phase: "awaiting-preferences", city, ...(country ? { country } : {}) },
          mcp,
        ),
      });
    }

    // Round 2: the retry carries the answers.
    const answers = acceptedContent(
      mcp.mcpReq.inputResponses,
      "preferences",
      preferenceResponseSchema,
    );

    if (!answers) {
      // Declined or cancelled: answer with what we can rather than looping.
      return {
        content: [
          {
            type: "text" as const,
            text: `No preferences given, so I can't tailor a suggestion for ${previous.city}. Ask again when you're ready.`,
          },
        ],
      };
    }

    const weather = new WeatherService(httpClient);
    const current = await weather.getCurrentWeather(previous.city, previous.country);

    const celsius = current.temperature;
    const shown =
      answers.units === "fahrenheit"
        ? `${Math.round((celsius * 9) / 5 + 32)}°F`
        : `${Math.round(celsius)}°C`;

    return {
      content: [
        {
          type: "text" as const,
          text:
            `${current.location.name}: ${shown}, ${current.condition.toLowerCase()}.\n` +
            `For ${answers.activity}: ${suggest(celsius, current.condition)}`,
        },
      ],
    };
  },
});

/** Deliberately simple — the point of this tool is the protocol, not the advice. */
function suggest(celsius: number, condition: string): string {
  const wet = /rain|drizzle|shower|snow|thunder/i.test(condition);
  const layer =
    celsius < 5
      ? "a heavy coat, hat and gloves"
      : celsius < 15
        ? "a jacket over a long-sleeve layer"
        : celsius < 24
          ? "a light long-sleeve or a t-shirt"
          : "light, breathable clothing and sun protection";

  return wet ? `${layer}, plus a waterproof shell and something for your feet.` : `${layer}.`;
}
