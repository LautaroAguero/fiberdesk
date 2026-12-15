/**
 * Turns a failed model call into what a visitor may be told.
 *
 * The SDK builds an error's message from the HTTP status and the provider's
 * JSON body, which is a log line, not a sentence for a visitor — and on a
 * public page it would show the provider's text and request id to anyone. So
 * this is the only place that reads an upstream error, and what it returns
 * never quotes one. The route logs the original. See design.md
 * (add-public-demo), decision 7.
 */

import Anthropic from "@anthropic-ai/sdk";

/** Identifies a failure to the client without naming the provider's own codes. */
export type ErrorCode = "usage_limit" | "busy" | "too_long" | "failed";

export interface DescribedError {
  code: ErrorCode;
  message: string;
}

/**
 * How the provider's message starts when a limit the customer set is reached.
 * It answers with a plain 400 `invalid_request_error` and documents no code for
 * the case, so this prefix is the only signal. If the wording changes, the
 * visitor reads `failed` instead of `usage_limit`; the spend is capped anyway.
 */
const CUSTOMER_LIMIT_PREFIX = "You have reached your specified";

/** The documented code of a 429 that means "the tier's own cap", not "slow down". */
const TIER_LIMIT_CODE = "enforced_spend_limit_reached";

const USAGE_LIMIT: DescribedError = {
  code: "usage_limit",
  message:
    "The demo has used up its budget for now. The map still works; the chat comes back when the budget resets.",
};

const BUSY: DescribedError = {
  code: "busy",
  message: "The assistant is busy right now. Try again in a minute.",
};

const FAILED: DescribedError = {
  code: "failed",
  message: "Something went wrong while answering. Please try again.",
};

/** The `error` object inside the provider's body: `{ type: "error", error: { … } }`. */
interface ProviderError {
  message?: unknown;
  details?: { error_code?: unknown } | null;
}

function providerError(error: InstanceType<typeof Anthropic.APIError>): ProviderError {
  const body = error.error as { error?: ProviderError | null } | undefined;
  return body?.error ?? {};
}

function isUsageLimit(error: InstanceType<typeof Anthropic.APIError>): boolean {
  if (error.status === 402 || error.type === "billing_error") return true;

  const { message, details } = providerError(error);
  if (details?.error_code === TIER_LIMIT_CODE) return true;
  return (
    error instanceof Anthropic.BadRequestError &&
    typeof message === "string" &&
    message.startsWith(CUSTOMER_LIMIT_PREFIX)
  );
}

/**
 * Types are read as well as statuses: an error that arrives inside a stream that
 * already answered 200 has a type and no status.
 */
function isBusy(error: InstanceType<typeof Anthropic.APIError>): boolean {
  return (
    error instanceof Anthropic.APIConnectionError ||
    error.status === 429 ||
    (typeof error.status === "number" && error.status >= 500) ||
    error.type === "rate_limit_error" ||
    error.type === "overloaded_error"
  );
}

/** The sentence and code for a failure. Never contains any of the error's own text. */
export function describeUpstreamError(error: unknown): DescribedError {
  if (error instanceof Anthropic.APIError) {
    if (isUsageLimit(error)) return USAGE_LIMIT;
    if (isBusy(error)) return BUSY;
  }
  return FAILED;
}
