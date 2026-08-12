import { randomBytes } from "node:crypto";
import { createRequestStateCodec, type RequestStateCodec } from "@modelcontextprotocol/server";
import type { Env } from "../config/env.js";
import type { Logger } from "./logger.js";

/** How long a paused multi-round-trip call may sit before its state expires. */
const STATE_TTL_SECONDS = 600;

let cached: { secret: string; codec: RequestStateCodec<unknown> } | undefined;

/**
 * The signing codec for multi-round-trip (MRTR) request state.
 *
 * Under 2026-07-28 the protocol is stateless, so a handler that pauses for user
 * input cannot keep anything in memory between rounds: it hands the client an
 * opaque `requestState` string and gets it back on the retry. This codec signs
 * that string so a client cannot forge or tamper with it.
 *
 * The payload is **signed, not encrypted** — it is readable by the client. Never
 * put secrets in it.
 *
 * When `REQUEST_STATE_SECRET` is unset a random key is generated so the template
 * works out of the box, but state then dies with the process and cannot be shared
 * across replicas. Set the secret for any real deployment.
 */
export function getRequestStateCodec<T = unknown>(
  config: Env,
  logger: Logger,
): RequestStateCodec<T> {
  const secret = config.REQUEST_STATE_SECRET ?? ephemeralSecret(logger);

  if (!cached || cached.secret !== secret) {
    cached = {
      secret,
      codec: createRequestStateCodec<unknown>({ key: secret, ttlSeconds: STATE_TTL_SECONDS }),
    };
  }

  return cached.codec as RequestStateCodec<T>;
}

let ephemeral: string | undefined;

function ephemeralSecret(logger: Logger): string {
  if (!ephemeral) {
    ephemeral = randomBytes(32).toString("hex");
    logger.warn(
      "REQUEST_STATE_SECRET is not set; generated an ephemeral key. " +
        "Multi-round-trip calls will break across restarts and across replicas.",
    );
  }
  return ephemeral;
}
