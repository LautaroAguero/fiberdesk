import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, test, vi } from "vitest";

import { getAnthropicApiKey } from "@/lib/assistant/env";
import { describeUpstreamError } from "@/lib/assistant/upstream-error";

/** An error as the SDK builds it from an HTTP response. */
function httpError(
  status: number,
  type: string,
  message: string,
  { details, headers = {} }: { details?: unknown; headers?: Record<string, string> } = {},
) {
  const body = { type: "error", error: { type, message, ...(details ? { details } : {}) } };
  return Anthropic.APIError.generate(status, body, undefined, new Headers(headers));
}

/** An error as the SDK builds it from an `error` event inside a 200 stream: a type, no status. */
function inStreamError(type: Anthropic.ErrorType, message: string) {
  return new Anthropic.APIError(undefined, { type: "error", error: { type, message } }, undefined, new Headers(), type);
}

describe("the spend limit is reached", () => {
  test.each([
    [
      "a limit the customer set",
      httpError(
        400,
        "invalid_request_error",
        "You have reached your specified workspace API usage limits. You will regain access on 2027-01-01.",
      ),
    ],
    [
      "the tier's own cap",
      httpError(429, "rate_limit_error", "Spend limit reached.", {
        details: { error_code: "enforced_spend_limit_reached" },
      }),
    ],
    ["a billing problem, by status", httpError(402, "billing_error", "Payment required.")],
    ["a billing problem, by type alone", inStreamError("billing_error", "Payment required.")],
  ])("%s", (_name, error) => {
    expect(describeUpstreamError(error)).toEqual({
      code: "usage_limit",
      message:
        "The demo has used up its budget for now. The map still works; the chat comes back when the budget resets.",
    });
  });
});

describe("the provider is busy", () => {
  test.each([
    ["429", httpError(429, "rate_limit_error", "Slow down.")],
    ["500", httpError(500, "api_error", "Internal server error.")],
    ["529", httpError(529, "overloaded_error", "Overloaded.")],
    ["rate_limit_error with no status", inStreamError("rate_limit_error", "Slow down.")],
    ["overloaded_error with no status", inStreamError("overloaded_error", "Overloaded.")],
    ["a connection error", new Anthropic.APIConnectionError({ message: "Connection error." })],
    ["a timeout", new Anthropic.APIConnectionTimeoutError()],
  ])("%s", (_name, error) => {
    expect(describeUpstreamError(error)).toEqual({
      code: "busy",
      message: "The assistant is busy right now. Try again in a minute.",
    });
  });
});

describe("anything else failed", () => {
  test.each([
    ["a 400 for another reason", httpError(400, "invalid_request_error", "messages.0: invalid")],
    [
      "a 400 that only quotes the limit's wording",
      httpError(400, "invalid_request_error", "messages.0: 'You have reached your specified' is invalid"),
    ],
    ["an error that is not the SDK's", new Error("You have reached your specified limit")],
    ["something that is not an error", "boom"],
    ["nothing", undefined],
  ])("%s", (_name, error) => {
    expect(describeUpstreamError(error).code).toBe("failed");
  });

  test("a body without the documented shape does not throw", () => {
    expect(describeUpstreamError(Anthropic.APIError.generate(400, {}, undefined, new Headers())).code).toBe("failed");
    expect(describeUpstreamError(Anthropic.APIError.generate(403, undefined, "x", new Headers())).code).toBe("failed");
  });

  test("a rejected key leaks neither the provider's text nor its request id", () => {
    const error = httpError(401, "authentication_error", "MARKER invalid x-api-key", {
      headers: { "request-id": "req_marker_123" },
    });
    // The original, which the route logs, has both.
    expect(error.message).toContain("MARKER");
    expect(error.requestID).toBe("req_marker_123");

    const described = JSON.stringify(describeUpstreamError(error));
    expect(described).toContain('"failed"');
    expect(described).not.toContain("MARKER");
    expect(described).not.toContain("req_marker_123");
  });
});

describe("configuration errors keep their own text", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("the missing-key error still names ANTHROPIC_API_KEY", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(() => getAnthropicApiKey()).toThrow("ANTHROPIC_API_KEY");
  });
});
